// Whether the main pointer is a finger: no Shift, no right button, no hover.
// The 3D view's hints say what a finger can do.
export const TOUCH = window.matchMedia("(hover: none)").matches;
