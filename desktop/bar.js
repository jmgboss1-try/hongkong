/* global hk */
const $ = id => document.getElementById(id)
let wasOpen = false

$('back').onclick = () => hk.act('back')
$('forward').onclick = () => hk.act('forward')
$('reload').onclick = () => hk.act('reload')
$('home').onclick = () => hk.act('home')
$('minus').onclick = () => hk.act('zoom', -0.1)
$('plus').onclick = () => hk.act('zoom', 0.1)
$('split').onclick = () => hk.act('split')
$('settings').onclick = () => hk.act('settings')
$('rest').onclick = () => hk.act('rest')
$('save').onclick = () => hk.act('saveUrls', Object.fromEntries([...document.querySelectorAll('input')].map(i => [i.name, i.value])))

hk.onState(s => {
  const active = s.split && s.focused === 'right' ? s.right : s.left
  $('tabs').replaceChildren(...s.sites.map(site => {
    const b = document.createElement('button')
    const shown = site.id === s.left || (s.split && site.id === s.right)
    b.className = 'tab' + (site.id === active ? ' on' : shown ? ' side' : '')
    b.textContent = site.name
    b.onclick = () => hk.act('tab', site.id)
    return b
  }))
  $('back').disabled = !s.canBack
  $('forward').disabled = !s.canForward
  $('panel').hidden = !s.settingsOpen
  $('msg').textContent = s.settingsOpen ? '' : s.message
  if (s.settingsOpen && !wasOpen) {
    $('urls').replaceChildren(...s.sites.map(site => {
      const label = document.createElement('label')
      const span = document.createElement('span')
      const input = document.createElement('input')
      span.textContent = site.name
      input.name = site.id
      input.value = site.url
      input.placeholder = 'https://'
      label.append(span, input)
      return label
    }))
  }
  wasOpen = s.settingsOpen
})
