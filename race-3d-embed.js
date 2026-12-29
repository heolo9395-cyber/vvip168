(() => {
  let frame;

  function setup() {
    const track = document.getElementById('track');
    if (!track) return;
    const style = document.createElement('style');
    style.textContent = `
      .race-3d-frame { width: 100%; height: min(620px, 62vw); min-height: 420px; border: 1px solid rgba(125,211,252,.22); border-radius: 12px; overflow: hidden; background: #07101d; box-shadow: inset 0 0 30px rgba(0,0,0,.35); }
      .race-3d-frame iframe { display: block; width: 100%; height: 100%; border: 0; background: #07101d; }
      @media (max-width: 700px) { .race-3d-frame { height: 70vw; min-height: 360px; } }
    `;
    document.head.appendChild(style);
    frame = document.createElement('div');
    frame.className = 'race-3d-frame';
    frame.innerHTML = '<iframe id="race3dFrame" src="./race-3d.html?embedded=1&v=4" title="VVIP68 3D赛马开奖直播"></iframe>';
    track.parentNode.insertBefore(frame, track);
    track.style.display = 'none';
    const iframe = frame.querySelector('iframe');
    const send = (msg) => iframe.contentWindow?.postMessage(msg, location.origin);
    let current = null;
    window.addEventListener('message', (e) => {
      if (e.source !== iframe.contentWindow) return;
      if (e.data?.type === 'VVIP68_RACE_READY' && current) send(current);
      if (e.data?.type === 'VVIP68_RACE_FINISH') window.dispatchEvent(new CustomEvent('race-finish', { detail: e.data.issue }));
    });
    window.VvipRace = {
      start(issue, order, startAt) { current = { type: 'VVIP68_RACE_RESULT', issue, order, startAt }; send(current); },
      reset() { current = null; send({ type: 'VVIP68_RACE_RESET' }); },
      countdown(seconds) { send({ type: 'VVIP68_RACE_COUNTDOWN', seconds }); },
    };
  }

  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', setup, { once: true });
  else setup();
})();
