import {canSave} from './mani-state.js';

export function setupSixClassInspection({request,getState,resultText,history,savedLink,$=id=>document.getElementById(id),targetMatches,captureBody,cameraVisible}) {
  const inspect = $('six-class-inspect');
  const screen = $('six-class-screen');
  const status = $('mani-six-class-status');
  let busy = false, lastSample = '', shownSession = '', shownGeneration;

  function update() {
    const state = getState();
    if (shownSession !== state.session || shownGeneration !== state.generation) {
      shownSession = state.session;
      shownGeneration = state.generation;
      screen.checked = false;
      status.textContent = '';
    }
    inspect.disabled = busy || !canSave(state) || !targetMatches();
    screen.disabled = !state.session || state.phase !== 'live' || !targetMatches();
  }

  async function run(mode) {
    const state = getState();
    if (busy || !canSave(state) || !targetMatches()) return;
    const {session,generation,displayed} = state;
    const {sourceSessionId,sequence} = displayed;
    const current = () => getState().session===session && getState().generation===generation;
    busy = true;
    update();
    try {
      const result = await request('/six-class',{sessionId:session,sourceSessionId,sequence,mode,...captureBody()},14000);
      if (!current()) return;
      if (mode === 'screen') {
        if (screen.checked && result.sequence===sequence && result.sourceSessionId===sourceSessionId) {
          status.textContent = '初筛帧 '+sequence+' · '+resultText(result);
        }
        return;
      }
      status.textContent = '已保存第 '+sequence+' 帧原图';
      savedLink(result.id);
      await history();
    } catch (error) {
      if (current() && (mode==='inspect' || screen.checked)) status.textContent = error.message;
    } finally {
      busy = false;
      update();
    }
  }

  inspect.addEventListener('click', () => {
    screen.checked = false;
    status.textContent = '正在保存当前原图…';
    void run('inspect');
  });
  screen.addEventListener('change', () => {
    status.textContent = screen.checked ? '等待新的画面帧…' : '';
  });
  setInterval(update, 200);
  setInterval(() => {
    if (busy || !screen.checked || screen.disabled || document.hidden
        || !cameraVisible()) return;
    const frame = getState().displayed;
    if (!frame) return;
    const key = frame.sourceSessionId+':'+frame.sequence;
    if (lastSample === key) return;
    lastSample = key;
    void run('screen');
  }, 1200);
  update();
}
