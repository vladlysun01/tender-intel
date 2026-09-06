// Три крапки, що швидко пульсують по черзі — для "Генерую...", "AI друкує..."
// і будь-якого іншого місця очікування AI-відповіді. Анімація в globals.css
// (@keyframes dot-pulse), тут просто розмітка + затримки для хвилі.
export default function PulseDots({ color = "currentColor", size = 5 }: { color?: string; size?: number }) {
  return (
    <span style={{ display: "inline-flex", gap: Math.round(size * 0.7), alignItems: "center" }}>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="dot-pulse"
          style={{
            width: size,
            height: size,
            borderRadius: "50%",
            background: color,
            animationDelay: `${i * 0.12}s`,
          }}
        />
      ))}
    </span>
  );
}
