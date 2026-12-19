import { describe, expect, it } from 'vitest'
import { injectHead } from '../seo.ts'

const template = '<html><head><title>Lunelia</title><meta name="description" content="x"><meta property="og:title" content="x"><meta property="og:description" content="x"><meta property="og:image" content="x"></head><body><script src="/app.js"></script></body></html>'

describe('injectHead', () => {
  it('no copia trozos de la página si el texto del local lleva $ especiales', () => {
    const html = injectHead(template, {
      title: "Bar $' $&",
      description: "Tapas $` y $'",
      url: 'https://adeliareservas.com/reservar/bar',
      image: 'https://example.com/a.jpg',
      jsonLd: { name: "$'" },
    } as never)
    expect(html.match(/<script src="\/app.js">/g)).toHaveLength(1)
    expect(html).toContain('<title>Bar $&#39; $&amp;</title>')
    expect(html.match(/<head>/g)).toHaveLength(1)
  })
})
