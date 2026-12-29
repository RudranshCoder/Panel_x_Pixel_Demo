import type { Metadata } from "next";

export const metadata: Metadata = { title: "Font compare" };

const FONTS = [
  { name: "Fraunces Variable (current)", family: "\"Fraunces Variable\", Georgia, serif", weight: 500 },
  { name: "Newsreader Variable", family: "\"Newsreader Variable\", Georgia, serif", weight: 500 },
  { name: "Cormorant Garamond", family: "\"Cormorant Garamond\", Georgia, serif", weight: 500 },
  { name: "Instrument Serif", family: "\"Instrument Serif\", Georgia, serif", weight: 400 },
];

export default function FontComparePage() {
  return (
    <main style={{ padding: "40px 44px", maxWidth: 1200, margin: "0 auto" }}>
      <h1 style={{ fontFamily: "var(--serif)", fontWeight: 500, fontSize: 32, marginBottom: 24 }}>Heading font options</h1>
      <p style={{ color: "var(--muted)", marginBottom: 40, maxWidth: 720, lineHeight: 1.6 }}>
        Dashboard heading: "Your watch and read archive". Anime heading: "Anime library". Compare size, weight and line breaks.
      </p>
      <div style={{ display: "grid", gap: 48 }}>
        {FONTS.map((f) => (
          <section key={f.name} style={{ border: "1px solid var(--hair)", borderRadius: 8, padding: 28, background: "var(--ink-2)" }}>
            <div style={{ fontFamily: "var(--mono)", fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--faint)", marginBottom: 20 }}>{f.name}</div>
            <div style={{ marginBottom: 28 }}>
              <div style={{ fontFamily: "var(--mono)", fontSize: 10, color: "var(--faint)", marginBottom: 6, textTransform: "uppercase", letterSpacing: ".1em" }}>Dashboard · h1 display</div>
              <h2 style={{ fontFamily: f.family, fontWeight: f.weight, fontSize: "clamp(46px, 6.2vw, 88px)", lineHeight: 0.94, letterSpacing: "-.03em", margin: 0, color: "var(--paper)" }}>Your watch and read archive</h2>
            </div>
            <div style={{ marginBottom: 28 }}>
              <div style={{ fontFamily: "var(--mono)", fontSize: 10, color: "var(--faint)", marginBottom: 6, textTransform: "uppercase", letterSpacing: ".1em" }}>Anime · h1 display</div>
              <h2 style={{ fontFamily: f.family, fontWeight: f.weight, fontSize: "clamp(46px, 6.2vw, 88px)", lineHeight: 0.94, letterSpacing: "-.03em", margin: 0, color: "var(--paper)" }}>Anime library</h2>
            </div>
            <div>
              <div style={{ fontFamily: "var(--mono)", fontSize: 10, color: "var(--faint)", marginBottom: 6, textTransform: "uppercase", letterSpacing: ".1em" }}>Hero title style</div>
              <h3 style={{ fontFamily: f.family, fontWeight: 480, fontSize: "clamp(38px, 5.2vw, 76px)", lineHeight: 0.94, letterSpacing: "-.035em", margin: 0, color: "var(--paper)" }}>Frieren: Beyond Journey's End</h3>
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
