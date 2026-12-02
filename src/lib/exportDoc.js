// 화면의 문서(보고서·명세서) 한 덩어리를 그림으로 떠서 PNG·한 장짜리 PDF로 저장하거나 인쇄한다.
// 브라우저 인쇄(window.print)는 앱 화면 전체 폭으로 잡혀 여러 장으로 나뉘거나 오른쪽이 잘려서, 문서만 그림으로 떠서 쓴다.
// html2canvas·jspdf 는 누를 때만 불러온다.

// width: 그림으로 뜰 때의 문서 폭(px). 폰처럼 좁은 화면에서도 같은 모양으로 나오게 고정
export async function captureEl(el, { width = 820 } = {}) {
  const { default: html2canvas } = await import('html2canvas')
  if (document.fonts?.ready) await document.fonts.ready
  return html2canvas(el, {
    scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false,
    windowWidth: Math.max(width + 40, window.innerWidth),
    onclone: (doc, clone) => {
      clone.style.width = `${width}px`; clone.style.maxWidth = 'none'; clone.style.overflow = 'visible'
      clone.setAttribute('data-export-root', '')
      // 앱 화면용 꾸밈 끄기: 줄이 차례로 나타나는 움직임(그림을 뜨는 사이 흐리거나 빈 줄로 찍힘), 카드형의 둥근 표 머리
      const st = doc.createElement('style')
      st.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}'
        + '[data-export-root] th,[data-export-root] td{border-radius:0!important}'
      doc.head.appendChild(st)
    },
  })
}

function download(href, name) {
  const a = document.createElement('a')
  a.href = href; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
}

export async function saveAsImage(el, name, opts) {
  const canvas = await captureEl(el, opts)
  const blob = await new Promise(res => canvas.toBlob(res, 'image/png'))
  const url = URL.createObjectURL(blob)
  download(url, `${name}.png`)
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

// A4 한 장: 문서가 가로로 길면 가로 방향, 여백 10mm 안에 비율 그대로 맞춤
function onePagePdf(jsPDF, canvas) {
  const landscape = canvas.width > canvas.height * 1.15
  const pdf = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' })
  const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight(), m = 10
  const k = Math.min((pw - m * 2) / canvas.width, (ph - m * 2) / canvas.height)
  const w = canvas.width * k, h = canvas.height * k
  pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', (pw - w) / 2, m, w, h)
  return pdf
}

export async function saveAsPdf(el, name, opts) {
  const [canvas, { jsPDF }] = await Promise.all([captureEl(el, opts), import('jspdf')])
  onePagePdf(jsPDF, canvas).save(`${name}.pdf`)
}

// 인쇄: 문서 그림 한 장만 담은 숨은 iframe 을 인쇄 (팝업 차단에 안 걸림)
export async function printDoc(el, opts) {
  const canvas = await captureEl(el, opts)
  const src = canvas.toDataURL('image/png')
  const frame = document.createElement('iframe')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  document.body.appendChild(frame)
  const d = frame.contentDocument
  d.open()
  d.write(`<!doctype html><html><head><style>@page{size:A4 ${canvas.width > canvas.height * 1.15 ? 'landscape' : 'portrait'};margin:10mm}html,body{margin:0}img{width:100%;max-height:100%;object-fit:contain;display:block}</style></head><body><img src="${src}"></body></html>`)
  d.close()
  const img = d.querySelector('img')
  await new Promise(res => { if (img.complete) res(); else img.onload = res })
  frame.contentWindow.focus()
  frame.contentWindow.print()
  setTimeout(() => frame.remove(), 60000)
}
