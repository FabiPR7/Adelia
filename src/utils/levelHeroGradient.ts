/** Oscurece un color hasta que el texto blanco se lee encima (contraste 4,5 o más). */
export function readableHeroColor(hex: string): string {
  const value = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#db5a34'
  let rgb = [1, 3, 5].map((start) => Number.parseInt(value.slice(start, start + 2), 16))
  const luminance = () => {
    const [r, g, b] = rgb.map((part) => {
      const channel = part / 255
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  // Los rótulos pequeños son blancos con algo de transparencia: se deja margen.
  while (luminance() > 0.12) rgb = rgb.map((part) => Math.floor(part * 0.92))
  return `#${rgb.map((part) => part.toString(16).padStart(2, '0')).join('')}`
}
