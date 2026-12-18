//! Files on a Bambu printer's storage, over implicit FTPS (port 990):
//! uploads, downloads from any offset, listings.
//!
//! The printer runs vsftpd with `require_ssl_reuse`: a passive data
//! connection is refused (`522 SSL connection failed: session reuse
//! required`) unless its TLS handshake resumes the control connection's
//! session. Both connections therefore use one rustls config with a private
//! session cache ([`tls::ftps_config`]) and the same server name.

use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use bytes::{Bytes, BytesMut};
use chrono::NaiveDateTime;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::net::TcpStream;
use tokio::time::timeout;
use tokio_rustls::TlsConnector;
use tokio_rustls::client::TlsStream;
use tokio_rustls::rustls::ClientConfig;
use tokio_rustls::rustls::pki_types::ServerName;

use crate::printer::tls;

pub const FTPS_PORT: u16 = 990;
const STEP_TIMEOUT: Duration = Duration::from_secs(20);
const CHUNK: usize = 64 * 1024;

#[derive(Debug)]
pub struct FtpsError(pub String);

impl std::fmt::Display for FtpsError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

type Result<T> = std::result::Result<T, FtpsError>;

fn err(msg: impl Into<String>) -> FtpsError {
    FtpsError(msg.into())
}

async fn step<T, E: std::fmt::Display>(
    what: &str,
    fut: impl Future<Output = std::result::Result<T, E>>,
) -> Result<T> {
    match timeout(STEP_TIMEOUT, fut).await {
        Ok(Ok(v)) => Ok(v),
        Ok(Err(e)) => Err(err(format!("{what}: {e}"))),
        Err(_) => Err(err(format!("{what}: timed out after {}s", STEP_TIMEOUT.as_secs()))),
    }
}

struct Control<S> {
    stream: BufReader<S>,
}

impl<S: AsyncRead + AsyncWrite + Unpin> Control<S> {
    /// Read one (possibly multi-line) reply: `(code, text)`.
    async fn reply(&mut self) -> Result<(u16, String)> {
        let mut text = String::new();
        let mut line = String::new();
        line.clear();
        let n = step("reading the server's reply", self.stream.read_line(&mut line)).await?;
        if n == 0 {
            return Err(err("the server closed the connection"));
        }
        let code: u16 = line
            .get(..3)
            .and_then(|c| c.parse().ok())
            .ok_or_else(|| err(format!("unexpected reply {line:?}")))?;
        text.push_str(line.trim_end());
        // "123-..." starts a multi-line reply that ends at "123 ...".
        if line.as_bytes().get(3) == Some(&b'-') {
            let end = format!("{code} ");
            loop {
                line.clear();
                let n = step("reading the server's reply", self.stream.read_line(&mut line)).await?;
                if n == 0 {
                    return Err(err("the server closed the connection"));
                }
                text.push('\n');
                text.push_str(line.trim_end());
                if line.starts_with(&end) {
                    break;
                }
            }
        }
        Ok((code, text))
    }

    async fn send(&mut self, command: &str) -> Result<()> {
        let stream = self.stream.get_mut();
        step("sending a command", stream.write_all(format!("{command}\r\n").as_bytes())).await?;
        step("sending a command", stream.flush()).await
    }

    /// Send a command and require a reply code in `ok`.
    async fn expect(&mut self, command: &str, shown: &str, ok: &[u16]) -> Result<String> {
        self.send(command).await?;
        let (code, text) = self.reply().await?;
        if ok.contains(&code) {
            Ok(text)
        } else {
            Err(err(format!("{shown} was refused: {text}")))
        }
    }
}

/// `227 Entering Passive Mode (h1,h2,h3,h4,p1,p2)` → the port.
fn passive_port(text: &str) -> Option<u16> {
    let inner = text.split('(').nth(1)?.split(')').next()?;
    let nums: Vec<u16> = inner.split(',').map(|n| n.trim().parse().ok()).collect::<Option<_>>()?;
    if nums.len() != 6 {
        return None;
    }
    Some(nums[4] * 256 + nums[5])
}

fn server_name(host: &str) -> Result<ServerName<'static>> {
    ServerName::try_from(host.to_string()).map_err(|e| err(format!("bad printer address {host:?}: {e}")))
}

async fn tls_connect(
    config: &Arc<ClientConfig>,
    name: &ServerName<'static>,
    addr: SocketAddr,
    what: &str,
) -> Result<TlsStream<TcpStream>> {
    let tcp = step(&format!("connecting to {addr} ({what})"), TcpStream::connect(addr)).await?;
    tcp.set_nodelay(true).ok();
    step(
        &format!("TLS handshake with {addr} ({what})"),
        TlsConnector::from(config.clone()).connect(name.clone(), tcp),
    )
    .await
}

/// A logged-in FTPS session with a printer.
pub struct Session {
    host: String,
    addr: SocketAddr,
    config: Arc<ClientConfig>,
    name: ServerName<'static>,
    control: Control<TlsStream<TcpStream>>,
}

impl Session {
    pub async fn open(host: &str, port: u16, access_code: &str) -> Result<Session> {
        let config = tls::ftps_config();
        let name = server_name(host)?;
        let addr: SocketAddr = step(&format!("resolving {host}"), tokio::net::lookup_host((host, port)))
            .await?
            .next()
            .ok_or_else(|| err(format!("{host} has no address")))?;
        let stream = tls_connect(&config, &name, addr, "control").await?;
        let mut control = Control { stream: BufReader::new(stream) };
        let (code, text) = control.reply().await?;
        if code != 220 {
            return Err(err(format!("unexpected greeting: {text}")));
        }
        control.expect("USER bblp", "USER", &[331, 230]).await?;
        control
            .expect(&format!("PASS {access_code}"), "the access code", &[230, 202])
            .await
            .map_err(|e| err(format!("{e} (is the access code current?)")))?;
        control.expect("PBSZ 0", "PBSZ", &[200]).await?;
        control.expect("PROT P", "PROT P", &[200]).await?;
        control.expect("TYPE I", "TYPE I", &[200]).await?;
        Ok(Session { host: host.to_string(), addr, config, name, control })
    }

    /// PASV, connect, send `command` (for a file's bytes from `offset` on);
    /// the data connection once the server accepted it, or the refusal
    /// `(code, text)`.
    async fn data(
        &mut self,
        command: &str,
        offset: u64,
    ) -> Result<std::result::Result<TlsStream<TcpStream>, (u16, String)>> {
        let pasv = self.control.expect("PASV", "PASV", &[227]).await?;
        let data_port = passive_port(&pasv).ok_or_else(|| err(format!("can't read the PASV reply: {pasv}")))?;
        // Connect to the control connection's address: the one in the reply
        // can be wrong behind NAT.
        let data_addr = SocketAddr::new(self.addr.ip(), data_port);
        let data_tcp = step(&format!("connecting to {data_addr} (data)"), TcpStream::connect(data_addr)).await?;
        if offset > 0 {
            self.control.expect(&format!("REST {offset}"), "REST", &[350]).await?;
        }
        self.control.send(command).await?;
        let (code, text) = self.control.reply().await?;
        if code != 150 && code != 125 {
            return Ok(Err((code, text)));
        }
        let stream = step(
            &format!("TLS handshake with {data_addr} (data)"),
            TlsConnector::from(self.config.clone()).connect(self.name.clone(), data_tcp),
        )
        .await?;
        if stream.get_ref().1.handshake_kind() != Some(tokio_rustls::rustls::HandshakeKind::Resumed) {
            eprintln!(
                "FTPS {}: the data connection did not resume the TLS session; the printer may refuse it",
                self.host
            );
        }
        Ok(Ok(stream))
    }

    /// Store `data` as `remote_path`; `progress(sent, total)` as bytes go out.
    pub async fn store(&mut self, remote_path: &str, data: &[u8], mut progress: impl FnMut(u64, u64)) -> Result<()> {
        check_path(remote_path)?;
        let mut data_stream = self
            .data(&format!("STOR {remote_path}"), 0)
            .await?
            .map_err(|(_, text)| err(format!("STOR {remote_path} was refused: {text}")))?;
        let total = data.len() as u64;
        let mut sent = 0u64;
        for chunk in data.chunks(CHUNK) {
            step("sending the file", data_stream.write_all(chunk)).await?;
            sent += chunk.len() as u64;
            progress(sent, total);
        }
        step("finishing the upload", data_stream.flush()).await?;
        // close_notify + FIN: the server's end-of-file.
        step("finishing the upload", data_stream.shutdown()).await?;
        // Then read until the server closes too. It may have sent TLS 1.3
        // session tickets we never read, and closing a socket with unread
        // input resets the connection, which can cut off the end of the file.
        let mut rest = Vec::new();
        let _ = timeout(STEP_TIMEOUT, data_stream.read_to_end(&mut rest)).await;
        drop(data_stream);
        let (code, text) = self.control.reply().await?;
        if code != 226 && code != 250 {
            return Err(err(format!("the upload of {remote_path} failed: {text}")));
        }
        Ok(())
    }

    /// Open `remote_path` for reading from byte `offset`. `Ok(None)` when the
    /// file doesn't exist.
    pub async fn open_file(&mut self, remote_path: &str, offset: u64) -> Result<Option<Download<'_>>> {
        check_path(remote_path)?;
        match self.data(&format!("RETR {remote_path}"), offset).await? {
            Ok(stream) => Ok(Some(Download { control: &mut self.control, stream, path: remote_path.to_string() })),
            Err((550, _)) => Ok(None),
            Err((_, text)) => Err(err(format!("RETR {remote_path} was refused: {text}"))),
        }
    }

    /// Fetch `remote_path`, at most `max_bytes` of it. `Ok(None)` when the
    /// file doesn't exist (or is bigger than that).
    pub async fn retrieve(&mut self, remote_path: &str, max_bytes: usize) -> Result<Option<Vec<u8>>> {
        let Some(mut file) = self.open_file(remote_path, 0).await? else { return Ok(None) };
        let mut out = Vec::new();
        while let Some(chunk) = file.chunk().await? {
            if out.len() + chunk.len() > max_bytes {
                file.abandon().await?;
                return Ok(None);
            }
            out.extend_from_slice(&chunk);
        }
        file.finish().await?;
        Ok(Some(out))
    }

    /// `len` bytes of `remote_path` from byte `offset` (fewer when the file
    /// ends before). `Ok(None)` when the file doesn't exist.
    pub async fn read_range(&mut self, remote_path: &str, offset: u64, len: usize) -> Result<Option<Vec<u8>>> {
        let Some(mut file) = self.open_file(remote_path, offset).await? else { return Ok(None) };
        let mut out = Vec::new();
        while let Some(chunk) = file.chunk().await? {
            out.extend_from_slice(&chunk);
            if out.len() >= len {
                out.truncate(len);
                break;
            }
        }
        file.abandon().await?;
        Ok(Some(out))
    }

    /// The files in `dir` (none when it doesn't exist).
    pub async fn list(&mut self, dir: &str) -> Result<Vec<Entry>> {
        check_path(dir)?;
        let stream = match self.data(&format!("LIST {dir}"), 0).await? {
            Ok(s) => s,
            Err((550, _)) => return Ok(Vec::new()),
            Err((_, text)) => return Err(err(format!("LIST {dir} was refused: {text}"))),
        };
        let mut listing = Download { control: &mut self.control, stream, path: dir.to_string() };
        let mut out = Vec::new();
        while let Some(chunk) = listing.chunk().await? {
            out.extend_from_slice(&chunk);
        }
        listing.finish().await?;
        Ok(String::from_utf8_lossy(&out).lines().filter_map(Entry::parse).collect())
    }

    /// When `remote_path` was last written, by the printer's own clock (which
    /// can be days off). `Ok(None)` when the file doesn't exist.
    pub async fn modified(&mut self, remote_path: &str) -> Result<Option<NaiveDateTime>> {
        check_path(remote_path)?;
        self.control.send(&format!("MDTM {remote_path}")).await?;
        match self.control.reply().await? {
            (213, text) => NaiveDateTime::parse_from_str(text[3..].trim(), "%Y%m%d%H%M%S")
                .map(Some)
                .map_err(|_| err(format!("can't read the MDTM reply: {text}"))),
            (550, _) => Ok(None),
            (_, text) => Err(err(format!("MDTM {remote_path} was refused: {text}"))),
        }
    }

    /// Log out (best effort).
    pub async fn quit(mut self) {
        if self.control.send("QUIT").await.is_ok() {
            let _ = self.control.reply().await;
        }
        let _ = timeout(STEP_TIMEOUT, self.control.stream.get_mut().shutdown()).await;
    }
}

/// A file being read. End it with [`Download::finish`] or
/// [`Download::abandon`], or the session can't be used any more.
pub struct Download<'a> {
    control: &'a mut Control<TlsStream<TcpStream>>,
    stream: TlsStream<TcpStream>,
    path: String,
}

impl Download<'_> {
    /// The next bytes; `None` at the end of the file.
    pub async fn chunk(&mut self) -> Result<Option<Bytes>> {
        let mut buf = BytesMut::with_capacity(CHUNK);
        let n = step("receiving the file", self.stream.read_buf(&mut buf)).await?;
        Ok((n > 0).then(|| buf.freeze()))
    }

    /// After the last byte: did the printer send the whole file?
    pub async fn finish(self) -> Result<()> {
        let Download { control, stream, path } = self;
        drop(stream);
        let (code, text) = control.reply().await?;
        if code != 226 && code != 250 {
            return Err(err(format!("the download of {path} failed: {text}")));
        }
        Ok(())
    }

    /// Hang up before the end. The printer calls it a failure (426), or not
    /// when everything was on its way already; either way it's done.
    pub async fn abandon(self) -> Result<()> {
        let Download { control, stream, .. } = self;
        drop(stream);
        control.reply().await.map(|_| ())
    }
}

/// A file in a listing.
#[derive(Debug, Clone, PartialEq)]
pub struct Entry {
    pub name: String,
    pub size: u64,
}

impl Entry {
    /// `-rw-r--r--    1 1002     1002     251785246 Dec 15 22:23 name.mp4`.
    /// Files only.
    fn parse(line: &str) -> Option<Entry> {
        let mut rest = line.strip_prefix('-')?;
        let mut size = None;
        // Mode, links, owner, group, size, month, day, time or year; the
        // name is the rest, spaces and all.
        for field in 0..8 {
            let (word, after) = rest.trim_start().split_once(' ')?;
            if field == 4 {
                size = word.parse().ok();
            }
            rest = after;
        }
        Some(Entry { name: rest.trim_end().to_string(), size: size? })
    }
}

fn check_path(path: &str) -> Result<()> {
    if path.contains(['\r', '\n']) {
        return Err(err("file names can't contain line breaks"));
    }
    Ok(())
}

/// Upload `data` as `remote_path` (e.g. `/Bracket-1a2b3c4d.gcode.3mf`).
/// `progress(sent, total)` is called as bytes go out.
pub async fn upload(
    host: &str,
    port: u16,
    access_code: &str,
    remote_path: &str,
    data: &[u8],
    progress: impl FnMut(u64, u64),
) -> Result<()> {
    check_path(remote_path)?;
    let mut session = Session::open(host, port, access_code).await?;
    session.store(remote_path, data, progress).await?;
    session.quit().await;
    Ok(())
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::sync::Mutex;
    use tokio::net::TcpListener;
    use tokio_rustls::TlsAcceptor;
    use tokio_rustls::rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer};
    use tokio_rustls::rustls::{self, HandshakeKind, ServerConfig};

    #[test]
    fn parses_pasv() {
        assert_eq!(passive_port("227 Entering Passive Mode (10,0,0,5,195,80)."), Some(50000));
        assert_eq!(passive_port("227 nonsense"), None);
    }

    #[test]
    fn parses_listings() {
        let line = "-rw-r--r--    1 1002     1002     251785246 Dec 15 22:23 ipcam-record.2026-12-15_14-18-28.9.mp4";
        let entry = Entry::parse(line).unwrap();
        assert_eq!(entry, Entry { name: "ipcam-record.2026-12-15_14-18-28.9.mp4".into(), size: 251_785_246 });
        let spaces = Entry::parse("-rw-r--r--    1 1002     1002       838454 Jun 20  2025 10 deg  triangle.3mf").unwrap();
        assert_eq!((spaces.name.as_str(), spaces.size), ("10 deg  triangle.3mf", 838_454));
        assert_eq!(Entry::parse("drwxr-xr-x    2 1002     1002         8192 Dec 16 01:28 thumbnail"), None);
        assert_eq!(Entry::parse("total 12"), None);
    }

    /// What the fake server saw, and the files it holds.
    #[derive(Default, Debug)]
    pub struct Seen {
        stored: Option<(String, Vec<u8>)>,
        /// Path, contents, MDTM time.
        pub files: Vec<(String, Vec<u8>, &'static str)>,
        /// Every RETR and where it started.
        pub reads: Vec<(String, u64)>,
        data_resumed: Option<bool>,
    }

    fn server_config() -> Arc<ServerConfig> {
        let key = rcgen::generate_simple_self_signed(vec!["printer.test".into()]).unwrap();
        let cert = CertificateDer::from(key.cert.der().to_vec());
        let pkey = PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(key.signing_key.serialize_der()));
        let config = ServerConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
            .with_safe_default_protocol_versions()
            .unwrap()
            .with_no_client_auth()
            .with_single_cert(vec![cert], pkey)
            .unwrap();
        Arc::new(config)
    }

    /// A minimal vsftpd stand-in: implicit TLS, uploads and reads, and like
    /// `require_ssl_reuse=YES` it refuses a data connection that didn't
    /// resume the control session.
    pub async fn fake_server(code: &'static str) -> (u16, Arc<Mutex<Seen>>) {
        let acceptor = TlsAcceptor::from(server_config());
        let control = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = control.local_addr().unwrap().port();
        let seen = Arc::new(Mutex::new(Seen::default()));
        let out = seen.clone();
        tokio::spawn(async move {
            while let Ok((tcp, _)) = control.accept().await {
                tokio::spawn(fake_session(acceptor.clone(), tcp, code, seen.clone()));
            }
        });
        (port, out)
    }

    async fn fake_session(acceptor: TlsAcceptor, tcp: TcpStream, code: &'static str, seen: Arc<Mutex<Seen>>) {
        let tls = acceptor.accept(tcp).await.unwrap();
        let mut s = BufReader::new(tls);
        let mut rest = 0usize;
        s.get_mut().write_all(b"220-Welcome\r\n220 ready\r\n").await.unwrap();
        // Like vsftpd: a fresh passive port per PASV.
        let mut data_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        loop {
            let mut line = String::new();
            if s.read_line(&mut line).await.unwrap() == 0 {
                return;
            }
            let line = line.trim_end();
            let reply = match line.split_once(' ').map_or((line, ""), |(a, b)| (a, b)) {
                ("USER", _) => "331 Please specify the password.".to_string(),
                ("PASS", p) if p == code => "230 Login successful.".to_string(),
                ("PASS", _) => "530 Login incorrect.".to_string(),
                ("PBSZ", _) | ("PROT", _) | ("TYPE", _) => "200 OK.".to_string(),
                ("PASV", _) => {
                    data_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
                    let data_port = data_listener.local_addr().unwrap().port();
                    format!("227 Entering Passive Mode (10,9,8,7,{},{}).", data_port / 256, data_port % 256)
                }
                ("STOR", path) => {
                    let path = path.to_string();
                    let (tcp, _) = data_listener.accept().await.unwrap();
                    s.get_mut().write_all(b"150 Ok to send data.\r\n").await.unwrap();
                    let mut data = acceptor.accept(tcp).await.unwrap();
                    let resumed = data.get_ref().1.handshake_kind() == Some(HandshakeKind::Resumed);
                    seen.lock().unwrap().data_resumed = Some(resumed);
                    if !resumed {
                        s.get_mut()
                            .write_all(b"522 SSL connection failed: session reuse required\r\n")
                            .await
                            .unwrap();
                        continue;
                    }
                    let mut buf = Vec::new();
                    data.read_to_end(&mut buf).await.unwrap();
                    seen.lock().unwrap().stored = Some((path, buf));
                    "226 Transfer complete.".to_string()
                }
                ("REST", n) => {
                    rest = n.parse().unwrap();
                    format!("350 Restart position accepted ({n}).")
                }
                ("MDTM", path) => {
                    let seen = seen.lock().unwrap();
                    match seen.files.iter().find(|(p, ..)| p == path) {
                        Some((_, _, time)) => format!("213 {time}"),
                        None => "550 Could not get file modification time.".to_string(),
                    }
                }
                ("LIST" | "RETR", path) => {
                    let offset = std::mem::take(&mut rest);
                    let bytes = {
                        let mut seen = seen.lock().unwrap();
                        if line.starts_with("LIST") {
                            let dir = format!("{path}/");
                            let entries = seen.files.iter().filter_map(|(p, b, _)| {
                                let name = p.strip_prefix(&dir).filter(|n| !n.contains('/'))?;
                                Some(format!("-rw-r--r--    1 1002     1002 {:>12} Dec 15 22:23 {name}\r\n", b.len()))
                            });
                            Some(entries.collect::<String>().into_bytes())
                        } else {
                            seen.reads.push((path.to_string(), offset as u64));
                            let uploaded = seen.stored.iter().map(|(p, b)| (p, b));
                            let held = seen.files.iter().map(|(p, b, _)| (p, b));
                            uploaded.chain(held).find(|(p, _)| *p == path).map(|(_, b)| b[offset..].to_vec())
                        }
                    };
                    match bytes {
                        None => "550 Failed to open file.".to_string(),
                        Some(bytes) => {
                            let (tcp, _) = data_listener.accept().await.unwrap();
                            s.get_mut().write_all(b"150 Opening BINARY mode data connection.\r\n").await.unwrap();
                            let mut data = acceptor.accept(tcp).await.unwrap();
                            let sent = data.write_all(&bytes).await.is_ok() && data.shutdown().await.is_ok();
                            if sent { "226 Transfer complete." } else { "426 Failure writing network stream." }.to_string()
                        }
                    }
                }
                ("QUIT", _) => {
                    let _ = s.get_mut().write_all(b"221 Goodbye.\r\n").await;
                    return;
                }
                _ => "500 Unknown command.".to_string(),
            };
            s.get_mut().write_all(format!("{reply}\r\n").as_bytes()).await.unwrap();
        }
    }

    #[tokio::test]
    async fn uploads_with_a_resumed_data_session() {
        let (port, seen) = fake_server("12345678").await;
        let data: Vec<u8> = (0..300_000u32).map(|i| (i % 251) as u8).collect();
        let mut last = (0, 0);
        upload("127.0.0.1", port, "12345678", "/Part-1.gcode.3mf", &data, |s, t| last = (s, t))
            .await
            .unwrap();
        let seen = seen.lock().unwrap();
        assert_eq!(seen.data_resumed, Some(true));
        let (path, stored) = seen.stored.as_ref().unwrap();
        assert_eq!(path, "/Part-1.gcode.3mf");
        assert_eq!(stored, &data);
        assert_eq!(last, (data.len() as u64, data.len() as u64));
    }

    /// Against a real server (a printer, or vsftpd configured like one):
    /// `FARMSLICER_FTPS_TEST=host:port:access_code cargo test -- --ignored live_upload`
    #[tokio::test]
    #[ignore]
    async fn live_upload() {
        let target = std::env::var("FARMSLICER_FTPS_TEST").expect("FARMSLICER_FTPS_TEST=host:port:code");
        let mut parts = target.splitn(3, ':');
        let (host, port, code) = (parts.next().unwrap(), parts.next().unwrap(), parts.next().unwrap());
        let data = vec![b'x'; 5 << 20];
        upload(host, port.parse().unwrap(), code, "/farmslicer-live-test.bin", &data, |_, _| {})
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn one_session_stores_and_retrieves() {
        let (port, _) = fake_server("12345678").await;
        let mut session = Session::open("127.0.0.1", port, "12345678").await.unwrap();
        session.store("/a.gcode.3mf", b"hello", |_, _| {}).await.unwrap();
        assert_eq!(session.retrieve("/missing.3mf", 1 << 20).await.unwrap(), None);
        assert_eq!(session.retrieve("/a.gcode.3mf", 1 << 20).await.unwrap().as_deref(), Some(&b"hello"[..]));
        assert_eq!(session.retrieve("/a.gcode.3mf", 3).await.unwrap(), None, "over the size cap");
        session.quit().await;
    }

    #[tokio::test]
    async fn reads_from_any_offset_and_hangs_up_early() {
        let (port, seen) = fake_server("12345678").await;
        let data: Vec<u8> = (0..3_000_000u32).map(|i| (i % 251) as u8).collect();
        seen.lock().unwrap().files.push(("/ipcam/a b.mp4".into(), data.clone(), "20261215222311"));
        let mut session = Session::open("127.0.0.1", port, "12345678").await.unwrap();
        // Cut short in the middle of a big file, then the session goes on.
        let got = session.read_range("/ipcam/a b.mp4", 1_000_000, 10).await.unwrap().unwrap();
        assert_eq!(got, data[1_000_000..1_000_010]);
        let got = session.read_range("/ipcam/a b.mp4", 2_999_990, 100).await.unwrap().unwrap();
        assert_eq!(got, data[2_999_990..], "to the end of the file");
        assert_eq!(session.read_range("/ipcam/none.mp4", 5, 10).await.unwrap(), None);
        // The offset is only for the read it was asked for.
        assert_eq!(session.read_range("/ipcam/a b.mp4", 0, 4).await.unwrap().unwrap(), data[..4]);
        assert_eq!(session.list("/ipcam").await.unwrap(), [Entry { name: "a b.mp4".into(), size: 3_000_000 }]);
        assert_eq!(session.list("/timelapse").await.unwrap(), []);
        let time = session.modified("/ipcam/a b.mp4").await.unwrap().unwrap();
        assert_eq!(time.to_string(), "2026-12-15 22:23:11");
        assert_eq!(session.modified("/ipcam/none.mp4").await.unwrap(), None);
        session.quit().await;
    }

    #[tokio::test]
    async fn wrong_access_code_is_reported() {
        let (port, _) = fake_server("12345678").await;
        let e = upload("127.0.0.1", port, "nope", "/x.gcode.3mf", b"x", |_, _| {})
            .await
            .unwrap_err();
        assert!(e.0.contains("access code"), "{e}");
    }
}
