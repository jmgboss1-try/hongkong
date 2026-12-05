// 화면 안의 탭을 둥근 탭 스위치(알약)로. 위쪽 하위 탭과 같은 모양·움직임 (.hk-pill 은 Layout 의 CSS가 둥글게, 부드럽게 만듦)
//  items = [[value, label, icon?], …]. 많으면 옆으로 밀어서 봄. fill 이면 줄 너비를 똑같이 나눠 꽉 채움
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'

export default function PillTabs({ value, onChange, items, label = '보기', fill = false, size = 'md' }) {
  const control = (
    <SegmentedControl label={label} size={size} layout={fill ? 'fill' : 'hug'} value={value} onChange={v => v && onChange(v)}>
      {items.filter(Boolean).map(([v, l, icon]) => <SegmentedControlItem key={v} value={v} label={l} icon={icon}/>)}
    </SegmentedControl>
  )
  return (
    <div className="hk-pill" style={{ overflowX: 'auto', scrollbarWidth: 'none' }}>
      {fill ? control : <div style={{ width: 'max-content' }}>{control}</div>}
    </div>
  )
}
