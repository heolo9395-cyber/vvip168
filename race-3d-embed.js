(() => {
  let frame;
  let startedIssue = null;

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
    frame.innerHTML = '<iframe id="race3dFrame" src="./race-3d.html?embedded=1" title="VVIP68 3D赛马开奖直播"></iframe>';
    track.parentNode.insertBefore(frame, track);
    track.style.display = 'none';
    window.setInterval(syncRace, 250);
  }

  function syncRace() {
    if (!frame) return;
    const statusEl = document.getElementById('status');
    const issue = document.getElementById('issue')?.textContent || '';
    const countdown = document.getElementById('countdown')?.textContent || '';
    if (!statusEl?.classList.contains('closed') || !issue || issue === '-' || startedIssue === issue) return;
    const match = countdown.match(/^(\d+):(\d{2})$/);
    if (!match) return;
    const countdownSeconds = Math.max(0, Math.min(20, Number(match[1]) * 60 + Number(match[2])));
    const iframe = frame.querySelector('iframe');
    if (!iframe?.contentWindow || iframe.contentDocument?.readyState !== 'complete') return;
    startedIssue = issue;
    iframe.contentWindow.postMessage({ type: 'VVIP68_RACE_START', countdownSeconds }, '*');
  }

  window.addEventListener('DOMContentLoaded', setup, { once: true });
})();
