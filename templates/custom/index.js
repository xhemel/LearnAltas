const button = document.createElement('button');
let n = Number(api.state.seconds) || 0;
function update() {
  button.textContent = (api.language === 'zh' ? '前进一秒' : 'Advance one second') + ' · ' + n + ' s · ' + (n * api.params.step) + ' m';
}
button.onclick = () => { n++; api.save({ seconds: n }); update(); };
api.root.append(button);
update();
