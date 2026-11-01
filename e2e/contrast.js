// Computed sRGB colours, alpha and ancestor group opacity. This deliberately
// measures solid backgrounds only; gradients/images need a separate pixel audit.
export async function measureContrast(locator, property = 'color') {
  return locator.evaluate((element, property) => {
    const rgba = value => {
      const values = value.match(/[\d.]+/g)?.map(Number) || [0, 0, 0, 0];
      return { r: values[0], g: values[1], b: values[2], a: values[3] ?? 1 };
    };
    const over = (front, back) => {
      const a = front.a + back.a * (1 - front.a);
      if (!a) return { r: 0, g: 0, b: 0, a: 0 };
      return Object.fromEntries(['r', 'g', 'b'].map(key => [key, (front[key] * front.a + back[key] * back.a * (1 - front.a)) / a]).concat([['a', a]]));
    };
    let foreground = rgba(getComputedStyle(element)[property]);
    let background = { r: 0, g: 0, b: 0, a: 0 };
    let opacity = 1;
    const images = [];
    for (let node = element; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.backgroundImage !== 'none') images.push(style.backgroundImage);
      const layer = rgba(style.backgroundColor);
      foreground = over(foreground, layer);
      background = over(background, layer);
      foreground.a *= Number(style.opacity);
      background.a *= Number(style.opacity);
      opacity *= Number(style.opacity);
    }
    const white = { r: 255, g: 255, b: 255, a: 1 };
    foreground = over(foreground, white);
    background = over(background, white);
    const luminance = color => ['r', 'g', 'b'].map(key => color[key] / 255)
      .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const a = luminance(foreground), b = luminance(background);
    return { text: element.textContent?.trim().slice(0, 80), foreground, background, opacity, images, ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
  }, property);
}
