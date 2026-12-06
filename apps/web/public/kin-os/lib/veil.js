// Overlap masked blur layers to soften the bottom edge without adding a colored fog.
export function addVeil(parent) {
  const veil = document.createElement('div');
  veil.className = 'veil';
  veil.setAttribute('aria-hidden', 'true');
  // Doubling the blur at each step makes the strip progressively softer toward the bottom.
  const blurs = [.75, 1.5, 3, 6, 12, 24];
  blurs.forEach((blur, i) => {
    const layer = document.createElement('i');
    const percent = (j) => `${Math.min(j / blurs.length * 100, 100)}%`;
    const end = i + 3 > blurs.length ? '#000' : 'transparent';
    const mask = `linear-gradient(to bottom, transparent ${percent(i)}, #000 ${percent(i + 1)}, #000 ${percent(i + 2)}, ${end} ${percent(i + 3)})`;
    layer.style.backdropFilter = layer.style.webkitBackdropFilter = `blur(${blur}px)`;
    layer.style.maskImage = layer.style.webkitMaskImage = mask;
    veil.append(layer);
  });
  parent.append(veil);
  return veil;
}
