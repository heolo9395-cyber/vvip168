(() => {
  const make = (file, loop) => { const a = new Audio('./' + file); a.preload = 'auto'; a.loop = !!loop; return a; };
  const bugle = make('horse_racing_bugle.mp3');
  const running = make('horse_running.mp3', true);
  const goal = make('horse_race_goal.mp3');
  const all = [bugle, running, goal];
  let enabled = true, unlocked = false, racing = false, bugledIssue = null;

  // 赛事声音播放时，把原背景音乐调小
  const duck = (on) => { const bg = document.getElementById('ambientAudio'); if (bg) bg.volume = on ? 0.06 : 0.28; };
  const stop = (a) => { a.pause(); a.currentTime = 0; };
  const play = (a, from = 0) => { if (!enabled) return; a.muted = false; a.currentTime = from; a.play().catch(() => {}); };

  // 浏览器规定：访客点过一次页面后，才能自动出声
  function unlock() {
    if (unlocked) return;
    unlocked = true;
    all.forEach((a) => {
      if (!a.paused) return;
      a.muted = true;
      a.play().then(() => { if (a.muted) { stop(a); a.muted = false; } }).catch(() => { unlocked = false; });
    });
    if (racing && running.paused) play(running);
  }
  const listen = (doc) => ['pointerdown', 'touchend', 'keydown'].forEach((t) => doc.addEventListener(t, unlock, true));
  listen(document);
  const hookFrame = () => {
    const f = document.getElementById('race3dFrame');
    if (!f) return void setTimeout(hookFrame, 300);
    const hook = () => { try { listen(f.contentDocument); } catch {} };
    f.addEventListener('load', hook); hook();
  };
  hookFrame();

  // 1. 起跑：背景奔跑声
  window.addEventListener('race-start', () => { racing = true; duck(true); stop(bugle); stop(goal); play(running); });
  // 3. 冲线：终点音效
  window.addEventListener('race-end', () => { racing = false; stop(running); play(goal); });
  goal.addEventListener('ended', () => duck(false));

  // 2. 倒数第 8 秒：号角
  setInterval(() => {
    const left = (Number(state.horseRound?.nextDrawAt || 0) - Date.now()) / 1000;
    if (left > 0 && left <= 8.05 && bugledIssue !== state.horseIssue && !racing) {
      bugledIssue = state.horseIssue;
      duck(true);
      play(bugle, Math.max(0, 8 - left));
    }
  }, 100);

  const nav = document.querySelector('.front-nav');
  if (nav) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'btn'; button.textContent = '音效：开';
    button.onclick = () => {
      enabled = !enabled;
      button.textContent = enabled ? '音效：开' : '音效：关';
      if (!enabled) { all.forEach(stop); duck(false); } else if (racing) play(running);
    };
    nav.append(button);
  }
})();
