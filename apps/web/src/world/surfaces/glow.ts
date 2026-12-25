// Painters of surfaces (paint.ts): what glows: lava, fire, light and portals.
import { SIZE, fill, flecks, noise, shade, type Painter } from "./brush";

const lava: Painter = (g, c, a, r) => {
  // molten rock: glowing veins (a) through dark crust (c); a bright c with a dark a is a pool of lava
  fill(g, c);
  noise(g, r, c, 200, 0.12);
  g.strokeStyle = a;
  for (let i = 0; i < 9; i++) {
    g.lineJoin = "round";
    g.lineCap = "round";
    g.lineWidth = 1 + r() * 2.5;
    g.beginPath();
    let x = r() * SIZE;
    let y = r() * SIZE;
    g.moveTo(x, y);
    for (let k = 0; k < 4; k++) {
      x += (r() - 0.5) * 26;
      y += (r() - 0.5) * 26;
      g.lineTo(x, y);
    }
    g.stroke();
    g.globalAlpha = 0.22;
    g.lineWidth += 4;
    g.stroke();
    g.globalAlpha = 1;
  }
  flecks(g, r, 20, () => "rgba(255,240,180,0.55)", 1.2);
};

const flame: Painter = (g, c, a) => {
  const fire = g.createLinearGradient(0, SIZE, 0, 0);
  fire.addColorStop(0, c);
  fire.addColorStop(0.35, "#ffbd29");
  fire.addColorStop(1, a);
  fill(g, fire);
};

const light: Painter = (g, c, a) => {
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 40);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.28, shade(c, 0.55));
  grad.addColorStop(0.66, c);
  grad.addColorStop(1, a);
  g.fillStyle = grad;
  g.fillRect(0, 0, SIZE, SIZE);
};

const portal: Painter = (g, c, a, r) => {
  const glow = g.createRadialGradient(32, 32, 0, 32, 32, 29);
  glow.addColorStop(0, "#fffaff");
  glow.addColorStop(0.18, c);
  glow.addColorStop(0.54, a);
  glow.addColorStop(0.81, "#24134b");
  glow.addColorStop(0.86, "#9247eb");
  glow.addColorStop(0.89, "#f4cbff");
  glow.addColorStop(0.93, "#8638d8");
  glow.addColorStop(1, "#24153e");
  fill(g, glow);
  g.save();
  g.translate(32, 32);
  for (let i = 0; i < 5; i++) {
    g.rotate(2 * Math.PI / 5);
    g.fillStyle = i % 2 ? "#99daff99" : "#ffeaff88";
    g.beginPath();
    g.moveTo(0, -25);
    g.bezierCurveTo(22, -16, 14, 4, 0, 0);
    g.bezierCurveTo(9, 1, 20, -12, 0, -25);
    g.fill();
  }
  g.fillStyle = "#fffaff";
  for (let i = 0; i < 36; i++) {
    g.rotate(2.4);
    const size = 0.35 + r() * 0.8;
    g.fillRect(8 + r() * 17, 0, size, size);
  }
  g.restore();
};

export const glowPainters = {
  lava,
  flame,
  light,
  portal,
} satisfies Record<string, Painter>;
