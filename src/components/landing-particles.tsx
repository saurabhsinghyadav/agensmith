import type { CSSProperties } from "react";
import styles from "@/components/public-pages.module.css";

type ParticleStyle = CSSProperties & {
  "--particle-drift": string;
  "--particle-opacity": number;
};

// Deterministic positions keep the server-rendered background stable without client-side randomness.
const particles = Array.from({ length: 120 }, (_, index): ParticleStyle => ({
  left: `${(index * 37 + 7) % 100}%`,
  top: `${(index * 61 + 13) % 100}%`,
  width: 1 + index % 3,
  height: 1 + index % 3,
  animationDuration: `${18 + index * 7 % 17}s`,
  animationDelay: `-${index * 11 % 35}s`,
  "--particle-drift": `${index * 29 % 100 - 50}px`,
  "--particle-opacity": 0.18 + index * 3 % 6 * 0.05,
}));

export function LandingParticles() {
  return <div className={styles.particleField} aria-hidden="true">
    {particles.map((style, index) => <span className={styles.particle} style={style} key={index} />)}
  </div>;
}