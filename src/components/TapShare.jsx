import { useEffect, useMemo, useState } from "react";
import qrcode from "qrcode-generator";
import { copyText, toast } from "./ui";

// "Tap & share": the quickest ways for a stylist to hand a client their page in person.
// 1) A full-screen QR code the client scans with their camera.
// 2) The phone's own share sheet (AirDrop, WhatsApp, Messages...).
// 3) An NFC sticker or card: tap a phone on it and the page opens. Android Chrome can write the tag from here;
//    on iPhone the stylist uses the free "NFC Tools" app. (Websites can't do phone-to-phone tap; only Apple/Google apps can.)

function qrSvg(text, dark = "#111") {
  const q = qrcode(0, "M"); q.addData(text); q.make();
  const n = q.getModuleCount(), pad = 4, size = n + pad * 2;
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + pad},${r + pad}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="${dark}"/></svg>`;
}

function downloadPng(svg, name) {
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas"); c.width = c.height = 1200;
    const g = c.getContext("2d"); g.imageSmoothingEnabled = false; g.drawImage(img, 0, 0, 1200, 1200);
    const a = document.createElement("a"); a.download = `${name}-qr.png`; a.href = c.toDataURL("image/png"); a.click();
  };
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

export default function TapShare({ url, name, slug }) {
  const [big, setBig] = useState(false);
  const [nfc, setNfc] = useState("");        // "", "waiting", "done"
  const svg = useMemo(() => qrSvg(url), [url]);
  const canNfc = typeof window !== "undefined" && "NDEFReader" in window;
  const canShare = typeof navigator !== "undefined" && !!navigator.share;

  useEffect(() => {
    if (!big) return;
    const k = e => e.key === "Escape" && setBig(false);
    document.addEventListener("keydown", k);
    // keep the screen bright and awake while the client scans, where the phone allows it
    let lock; navigator.wakeLock?.request("screen").then(l => { lock = l; }).catch(() => {});
    return () => { document.removeEventListener("keydown", k); lock?.release?.(); };
  }, [big]);

  const share = async () => {
    try { await navigator.share({ title: name, text: `Book with ${name}`, url }); }
    catch (e) { if (e?.name !== "AbortError") { copyText(url); } }
  };
  const writeTag = async () => {
    try {
      setNfc("waiting");
      const w = new window.NDEFReader();
      await w.write({ records: [{ recordType: "url", data: url }] });
      setNfc("done"); toast("Done. Tap any phone on the sticker to open your page.");
    } catch (e) {
      setNfc("");
      toast(e?.name === "NotAllowedError" ? "Allow NFC when your phone asks, then try again." : "Couldn't write the sticker. Hold it flat on the back of your phone and try again.");
    }
  };

  return (
    <div className="panel tapshare">
      <h3>Tap & share</h3>
      <p className="note">The fastest way to give a client your page in person, at the chair or at the door.</p>
      <div className="ts-grid">
        <button type="button" className="ts-qr" onClick={() => setBig(true)} aria-label="Show my QR code full screen">
          <span dangerouslySetInnerHTML={{ __html: svg }} />
        </button>
        <div className="rows">
          <button type="button" className="btn primary block" onClick={() => setBig(true)}>Show QR code</button>
          <p className="mini-note">The client points their phone camera at it and your page opens. No app needed.</p>
          {canShare
            ? <button type="button" className="btn block" onClick={share}>Share my page…</button>
            : <button type="button" className="btn block" onClick={() => copyText(url)}>Copy my link</button>}
          <p className="mini-note">{canShare ? "Send it by AirDrop, WhatsApp, Messages or anything on your phone." : "Paste it into WhatsApp, Messages or email."}</p>
          <button type="button" className="btn small" onClick={() => downloadPng(svg, slug)}>Download QR to print</button>
        </div>
      </div>

      <details className="howto">
        <summary>Tap to open: put your page on an NFC sticker or card</summary>
        <p className="note">An NFC sticker or card costs a few pounds online (search "NTAG215 NFC stickers"). Stick one on your mirror, desk or business card. When a client taps their phone on it, your page opens. Phones can't do this directly from one phone to another, but a sticker works on almost every phone.</p>
        {canNfc ? <>
          <ol>
            <li>Tap <b>Write my link to a sticker</b> below and allow NFC if your phone asks.</li>
            <li>Hold the sticker flat against the back of your phone, near the middle, until it says done.</li>
          </ol>
          <button type="button" className="btn primary" onClick={writeTag} disabled={nfc === "waiting"}>{nfc === "waiting" ? "Hold the sticker to your phone…" : nfc === "done" ? "✓ Written. Write another" : "Write my link to a sticker"}</button>
        </> : <ol>
          <li>On your iPhone, open the <b>App Store</b>, search for <b>NFC Tools</b> and install it (it's free).</li>
          <li>Open NFC Tools and tap <b>Write</b>, then <b>Add a record</b>, then <b>URL / URI</b>.</li>
          <li>Paste your link: <button type="button" className="linkbtn" onClick={() => copyText(url)}>copy {url.replace(/^https?:\/\//, "")}</button>, then tap <b>OK</b>.</li>
          <li>Tap <b>Write</b> and hold the sticker to the top of the back of your iPhone until it says done.</li>
          <li>Test it: tap another phone on the sticker and your page should open.</li>
        </ol>}
      </details>

      {big && (
        <div className="ts-full" role="dialog" aria-modal="true" aria-label="QR code" onClick={() => setBig(false)}>
          <p className="ts-name">{name}</p>
          <div className="ts-full-qr" dangerouslySetInnerHTML={{ __html: svg }} />
          <p className="ts-hint">Point your phone camera here to book</p>
          <p className="ts-url">{url.replace(/^https?:\/\//, "")}</p>
          <button type="button" className="btn" onClick={() => setBig(false)}>Close</button>
        </div>
      )}
    </div>
  );
}
