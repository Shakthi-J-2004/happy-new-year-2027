(() => {
  "use strict";

  const canvas = document.getElementById("sceneCanvas");
  const scene = new window.RooftopScene(canvas);
  const skyHint = document.getElementById("skyHint");

  // Click or tap anywhere on the night sky to burst golden fireworks
  canvas.addEventListener("pointerdown", (e) => {
    scene.handleSkyClick(e.clientX, e.clientY);
    if (skyHint) skyHint.classList.add("fade-out");
  });

  // Quick keyboard shortcuts for extra fireworks
  window.addEventListener("keydown", (e) => {
    const key = e.key.toLowerCase();
    if (key === "f") {
      scene.launchFinale();
    } else if (e.code === "Space") {
      e.preventDefault();
      scene.launchFirework(
        window.innerWidth * (0.2 + Math.random() * 0.6),
        window.innerHeight * (0.18 + Math.random() * 0.24)
      );
    }
  });

  // Gently fade out the hint after a few seconds
  if (skyHint) {
    setTimeout(() => skyHint.classList.add("fade-out"), 6000);
  }
})();
