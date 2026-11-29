import { useEffect, useState } from "react";

export function Modal({ onClose, children, label }) {
  useEffect(() => { const k = e => e.key === "Escape" && onClose(); document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k); }, [onClose]);
  return (
    <div className="scrim" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={label}>{children}</div>
    </div>
  );
}
export function SheetHead({ title, sub, onClose }) {
  return (
    <div className="sheet-h">
      <div><h2>{title}</h2>{sub && <p className="note">{sub}</p>}</div>
      <button className="x" onClick={onClose} aria-label="Close">✕</button>
    </div>
  );
}

let pushToast = () => {};
export const toast = msg => pushToast(msg);
export function Toaster() {
  const [msg, setMsg] = useState("");
  useEffect(() => { let t; pushToast = m => { setMsg(m); clearTimeout(t); t = setTimeout(() => setMsg(""), 3500); }; }, []);
  return msg ? <div className="toast" role="status">{msg}</div> : null;
}
export const Spinner = () => <div className="spinner" aria-label="Loading" />;

export function copyText(text) {
  try { navigator.clipboard.writeText(text).then(() => toast("Copied"), () => toast("Couldn't copy. Select the text and copy it.")); }
  catch { toast("Couldn't copy. Select the text and copy it."); }
}
