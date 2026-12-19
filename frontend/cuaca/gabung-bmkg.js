'use strict'
// Proses di luar thread peta. Setiap polygon CAP adalah satu area, bukan lubang.
// Union per rilis mempertahankan pulau terpisah dan lubang yang tidak tercakup.
importScripts('vendor/polygon-clipping-0.15.7.min.js')
self.onmessage = ({data}) => {
  const outlines = data.map(rings => {
    if (rings.length < 2) return null
    try {
      return polygonClipping.union(rings.map(ring => [ring])).flat()
    } catch {
      // Data yang tidak bisa digabung tetap digambar dengan geometri CAP.
      return null
    }
  })
  self.postMessage(outlines)
}
