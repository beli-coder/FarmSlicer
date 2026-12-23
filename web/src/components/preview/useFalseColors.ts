// Whether the filament view draws false colours (easy to tell apart) instead
// of the filaments' own: this browser's choice, for every preview.

import { useState } from "react";

const KEY = "farmslicer.preview.falseColors";

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function useFalseColors(): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(read);
  const choose = (v: boolean) => {
    setOn(v);
    try {
      localStorage.setItem(KEY, v ? "1" : "0");
    } catch {
      // Private window or blocked storage: the choice lasts this page.
    }
  };
  return [on, choose];
}
