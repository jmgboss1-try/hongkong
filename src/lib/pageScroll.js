// 휴대폰에서는 페이지가 창(window)이 아니라 .main-content 칸 안에서 스크롤돼요 (Layout).
// iOS 26 사파리에서 창이 스크롤되면 아래 고정 탭줄이 화면 가운데에 걸렸다가 늦게 내려가는 버그가 있어서예요.
// 페이지를 위로 올리거나 스크롤 위치를 읽을 땐 이 함수들을 써요 (PC에서는 그대로 창을 씀).
export function pageScroller() {
  const el = document.querySelector('.main-content')
  if (el && getComputedStyle(el).overflowY === 'auto') return el
  return null
}
export function pageScrollTo(opts) {
  const el = pageScroller()
  if (el) el.scrollTo(opts); else window.scrollTo(opts)
}
export function pageScrollBy(x, y) {
  const el = pageScroller()
  if (el) el.scrollBy(x, y); else window.scrollBy(x, y)
}
export const pageScrollX = () => { const el = pageScroller(); return el ? el.scrollLeft : window.scrollX }
export const pageScrollY = () => { const el = pageScroller(); return el ? el.scrollTop : window.scrollY }
