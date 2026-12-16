// Verified against gall.dcinside.com/_js/comment.js?v=261021-5 (2026-10-26).
// Writing never uses the read bridge or the site's submit handler (which retries
// CAPTCHA and saves guest passwords). Credentials remain in the live document.
const previewCommentBusy = new Set();

function previewCommentArticle(raw) {
  try {
    const url = new URL(raw);
    return url.origin === 'https://gall.dcinside.com' && !url.username && !url.password
      && /^\/(?:mgallery\/|mini\/|person\/)?board\/view\/$/.test(url.pathname)
      && /^[a-zA-Z0-9_]+$/.test(url.searchParams.get('id') || '')
      && /^[1-9]\d*$/.test(url.searchParams.get('no') || '') ? url : null;
  } catch (_) { return null; }
}

// Runs in MAIN in the requesting top-level tab. No tokens/cookies are returned
// through extension messaging; only non-secret form metadata and comment records.
async function previewCommentInPage(request) {
  const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
  const frames = [...document.querySelectorAll('iframe[data-dcbpv-compose-frame]')]
    .filter(frame => frame.dataset.dcbpvComposeFrame === request.key);
  if (frames.length !== 1) return fail('unavailable');
  const frame = frames[0];
  let win, doc, url;
  try {
    win = frame.contentWindow;
    doc = win.document;
    url = new URL(doc.URL);
    const expected = new URL(request.url);
    if (url.origin !== 'https://gall.dcinside.com' || url.pathname !== expected.pathname
      || url.searchParams.get('id') !== expected.searchParams.get('id')
      || url.searchParams.get('no') !== expected.searchParams.get('no')) return fail('unavailable');
  } catch (_) { return fail('unavailable'); }
  const value = id => doc.getElementById(id)?.value;
  const id = url.searchParams.get('id'), no = url.searchParams.get('no');
  const $ = win.jQuery;
  if(request.operation==='prepare'&&!frame.__dcbpvEditor&&$&&doc.readyState!=='complete'){
    // Preserve the site's own ready-handler order before moving its form.
    const ready=await new Promise(resolve=>{
      const timer=setTimeout(()=>resolve(false),2000);
      $(()=>{clearTimeout(timer);resolve(true);});
    });
    if(!ready||!frame.isConnected||frame.contentDocument!==doc)return fail('unavailable');
  }
  const expectedType = url.pathname.startsWith('/mgallery/') ? 'M'
    : url.pathname.startsWith('/mini/') ? 'MI' : url.pathname.startsWith('/person/') ? 'PR' : 'G';
  if (!$ || value('_GALLTYPE_') !== expectedType || !['Y', 'N'].includes(value('member_division'))
    || !doc.querySelector(`.repley_add[data-no="${no}"]`)
    || !value('e_s_n_o') || id === 'dclottery') return fail('unavailable');
  // Shared/reposted comment streams require a separate contract; don't guess.
  if (String($(doc).data('comment_id') || id) !== id
    || String($(doc).data('comment_no') || no) !== no) return fail('unavailable');
  // A gallery can carry a page-wide flag and an inactive template even when
  // this comment (including a reply) has no image challenge.
  const imageChallenge = () => {
    const field = doc.getElementById(`code_${no}`);
    if (!field || field.type === 'hidden' || field.disabled ||
        field.closest('[data-kcap-hide],[hidden]') || !field.getClientRects().length ||
        win.getComputedStyle(field).visibility !== 'visible') return null;
    return field;
  };
  const memo = doc.getElementById(`memo_${no}`);
  const maxLength = memo?.maxLength;
  if (!memo || memo.disabled || !Number.isInteger(maxLength) || maxLength < 1 || maxLength > 10000) return fail('unavailable');

  const nativeTargets = () => {
    const targets = [];
    doc.querySelectorAll('.cmt_info[data-no],.reply_info[data-no]').forEach(row => {
      const target = row.dataset.no;
      const parent = row.matches('.reply_info') ? row.closest('.reply_list[p-no]')?.getAttribute('p-no') : target;
      if (!/^[1-9]\d*$/.test(target || '') || !/^[1-9]\d*$/.test(parent || '')
        || !row.querySelector('.btn_reply_write_all,.btn_reply_write,.btn_re_reply_write_all')
        || row.closest('.dory,.deleted,.del')) return;
      targets.push({ id: target, parent });
    });
    const counts = new Map();
    for (const target of targets) counts.set(target.id, (counts.get(target.id) || 0) + 1);
    return targets.filter(target => counts.get(target.id) === 1);
  };
  const uniqueTargets = frame.__dcbpvEditor?.targets || nativeTargets();
  const hasChallenge = !!win._TS_CMT_?.mode;
  const challengeReady = () => !hasChallenge || !!win.ts_pass_left?.()
    || !!(win.turnstile && win.ts_cmt?.id != null && win.turnstile.getResponse(win.ts_cmt.id));
  const notify = (kind, detail = {}) => {
    const status=doc.getElementById('dcbpv-inline-status');
    if(status&&kind==='auth')status.textContent=detail.message||'';
    if(status&&kind==='submitting')status.textContent='전송 중…';
    if(status&&kind==='result')status.textContent=detail.result?.ok?'완료':'';
    window.postMessage({ type: 'dcb.previewComment.event', key: request.key, kind, ...detail }, location.origin);
  };
  if (request.operation === 'select' || request.operation === 'delete') {
    if (!frame.__dcbpvEditor) return fail('unavailable');
    return request.operation === 'select' ? frame.__dcbpvEditor.select(request.target, request.draft)
      : frame.__dcbpvEditor.openDelete(request.target);
  }
  if (request.operation === 'prepare') {
    if (frame.__dcbpvEditor) return frame.__dcbpvEditor.metadata();
    if (request.target && !uniqueTargets.some(row => row.id === request.target)) return fail('target');
    const input = memo;
    const button = doc.querySelector(`.repley_add[data-no="${no}"]`);
    const box = input.closest('.cmt_write_box');
    if (!box) return fail('unavailable');
    const session = frame.__dcbpvEditor = { target: '', targets: uniqueTargets, owned: new Map(), deleted: new Set(), records: null,
      uncertain: false, busy: false, captchaMode: '', captchaScope: '', widget: null, drafts: new Map(), mediaDrafts: new Map(),
      picker: null, pickerOpen: false, pickerPending: false, pickerDismissed: false };
    const surface = doc.createElement('div');
    surface.id = 'dcbpv-editor-surface';
    doc.body.appendChild(surface);
    box.id = 'dcbpv-native-editor';
    surface.appendChild(box);
    const authHost = doc.createElement('div');
    authHost.id = 'dcbpv-auth-host';
    surface.appendChild(authHost);
    const deleteBox = doc.createElement('section');
    deleteBox.id = 'dcbpv-delete-confirm';
    deleteBox.hidden = true;
    surface.appendChild(deleteBox);
    input.value = request.draft || '';
    input.setAttribute('aria-label', '댓글 내용');
    input.placeholder = '댓글을 남겨보세요';
    const guest = doc.getElementById(`name_${no}`);
    guest?.setAttribute('aria-label', '닉네임');
    const password = doc.getElementById(`password_${no}`);
    if (password) {
      password.autocomplete = 'off';
      password.setAttribute('aria-label', '댓글 비밀번호');
      password.placeholder = '비밀번호';
    }
    // Expose only input/authentication surfaces. Hidden article layout must not
    // contribute document height or create a second scrolling viewport.
    const style = doc.createElement('style');
    style.textContent = `
      html,body{margin:0!important;padding:0!important;min-width:0!important;width:100%!important;height:auto!important;min-height:0!important;overflow:hidden!important;background:transparent!important}
      body{display:flex!important;flex-direction:column!important}
      body>:not(#dcbpv-editor-surface):not(.dcbpv-auth-path):not(.dcbpv-native-auth){display:none!important}
      .dcbpv-auth-path{display:contents!important}
      .dcbpv-auth-path>:not(.dcbpv-auth-path):not(.dcbpv-native-auth){display:none!important}
      .dcbpv-native-auth{visibility:visible!important;position:relative!important;inset:auto!important;margin:8px 0!important;order:2}
      #dcbpv-editor-surface{display:flex;flex-direction:column;box-sizing:border-box;padding:4px;color:#24344c;font:14px/1.5 system-ui,sans-serif;order:1;--paper:#fff;--field:#f1f4f9;--line:#e2e7f0;--tool:#374b66;--muted:#65748a;--warn:#b4323f}
      #dcbpv-native-editor{display:contents!important;position:static!important;inset:auto!important;width:auto!important;min-width:0!important;border:0!important;margin:0!important;padding:0!important;background:transparent!important}
      #dcbpv-native-editor .fl,#dcbpv-native-editor .cmt_txt_cont,#dcbpv-native-editor .cmt_write{float:none!important;position:static!important;width:auto!important;min-width:0!important;margin:0!important;padding:0!important}
      #dcbpv-native-editor .fl{display:flex!important;flex-wrap:wrap!important;gap:8px!important}
      #dcbpv-native-editor>.fl{order:1}
      #dcbpv-native-editor .cmt_txt_cont{display:contents!important}
      #dcbpv-native-editor .cmt_write{order:2}
      #dcbpv-auth-host,#dcbpv-editor-surface>.dcbpv-native-auth,#dcbpv-native-editor .cmt_txt_cont>:not(.cmt_write):not(.cmt_cont_bottm){order:3}
      #dcbpv-native-editor .cmt_cont_bottm,#dcbpv-native-editor .cmt_txt_cont>.repley_add{order:4}
      #dcbpv-delete-confirm{order:5}
      #dcbpv-native-editor .user_info_input,#dcbpv-native-editor>.fl>:is(input[id^=name_],input[id^=password_]){
        flex:1 1 114px!important;min-width:0!important;max-width:240px!important;width:auto!important;
        box-sizing:border-box!important;margin:0!important
      }
      #dcbpv-native-editor .user_info_input{
        height:auto!important;padding:0!important;border:0!important;background:none!important
      }
      #dcbpv-native-editor .user_info_input input,#dcbpv-native-editor .fl input:is([id^=name_],[id^=password_]),#dcbpv-native-editor input[id^=code_]{
        width:100%!important;max-width:240px!important;box-sizing:border-box!important;height:36px!important;
        padding:6px 26px 6px 12px!important;background:var(--field)!important;color:inherit!important;
        font:inherit!important;border:1px solid transparent!important;border-radius:10px!important
      }
      #dcbpv-native-editor .cmt_write{height:auto!important;border:0!important;background:none!important}
      #dcbpv-native-editor textarea[id^=memo_]{
        box-sizing:border-box!important;display:block!important;width:100%!important;min-width:0!important;
        height:90px;min-height:76px!important;margin:5px 0!important;padding:10px 5px!important;
        border:0!important;outline:none!important;background:var(--paper)!important;color:inherit!important;
        font:15px/1.65 system-ui,sans-serif!important;white-space:pre-wrap!important;resize:vertical!important;caret-color:#547cfa
      }
      #dcbpv-native-editor :is(input,textarea)::placeholder{color:var(--muted)!important;opacity:1}
      #dcbpv-native-editor input:focus-visible{outline:2px solid #6499fa!important;outline-offset:0}
      #dcbpv-native-editor .cmt_textarea_label,#dcbpv-native-editor .tip_box2{display:none!important}
      #dcbpv-native-editor .cmt_cont_bottm{
        display:flex!important;align-items:center;flex-wrap:wrap;gap:8px;
        padding:10px 0 0!important;border:0!important;border-top:1px solid var(--line)!important;
        margin:0!important;background:none!important;width:100%!important;box-sizing:border-box!important
      }
      #dcbpv-native-editor .dccon_guidebox{
        position:relative!important;float:none!important;min-width:0;max-width:100%;
        display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin:0!important
      }
      #dcbpv-native-editor :is(.tx_dccon,.tx_txtcon){
        display:inline-flex!important;align-items:center;justify-content:center;gap:5px;
        width:auto!important;height:34px!important;padding:0 10px!important;margin:0!important;
        color:var(--tool)!important;background:var(--field)!important;border:0!important;border-radius:10px!important;
        font:600 13px/1 system-ui,sans-serif!important;cursor:pointer
      }
      #dcbpv-native-editor :is(.tx_dccon,.tx_txtcon,input[id^=name_],input[id^=password_]){
        background-image:linear-gradient(135deg,#a5caff1f,transparent)!important;
        box-shadow:inset 0 1px #cce5ff59,0 1px 3px #12295612
      }
      #dcbpv-native-editor :is(.tx_dccon,.tx_txtcon):hover{box-shadow:inset 0 0 0 1px #6499fa77}
      #dcbpv-native-editor :is(.tx_dccon,.tx_txtcon)>em{display:none!important}
      #dcbpv-native-editor .tx_dccon::before{
        content:"";width:15px;height:15px;box-sizing:border-box;border-radius:50%;border:1.4px solid;
        background:radial-gradient(circle at 33% 38%,currentColor 1px,transparent 1.2px),radial-gradient(circle at 67% 38%,currentColor 1px,transparent 1.2px),radial-gradient(ellipse 4px 3px at 50% 53%,transparent 55%,currentColor 60% 82%,transparent 87%) center bottom/100% 50% no-repeat
      }
      #dcbpv-native-editor .tx_txtcon::before{content:"T";font:600 15px/1 Georgia,serif}
      #dcbpv-inline-status,#dcbpv-counter{font:12px/1.4 system-ui,sans-serif;color:var(--muted);overflow-wrap:anywhere}
      #dcbpv-inline-status:empty{display:none}
      #dcbpv-counter{margin-left:auto;white-space:nowrap;font-variant-numeric:tabular-nums}
      #dcbpv-counter[data-near-limit]{color:var(--warn);font-weight:650}
      @media(max-width:360px){
        #dcbpv-native-editor .cmt_cont_bottm{gap:6px}
        #dcbpv-native-editor .dccon_guidebox{flex-basis:100%}
        #dcbpv-counter{margin-left:0}
      }
      #dcbpv-editor-surface:not(.dcbpv-picking) #dcbpv-native-editor :is(#div_con,#div_txtcon){position:relative!important;inset:auto!important;max-width:100%!important;width:min(440px,100%)!important;max-height:340px;overflow:auto;box-sizing:border-box}
      #dcbpv-native-editor :is(#div_con,#div_txtcon) :is(.dccon_list,.dccon_listbox,.txt_dccon_box){max-width:100%!important;box-sizing:border-box}
      #dcbpv-native-editor .repley_add{
        width:auto!important;min-width:88px!important;height:37px!important;float:none!important;
        display:inline-flex;align-items:center;justify-content:center;font:650 14px/1 system-ui,sans-serif!important;
        margin:0!important;padding:0 17px!important;white-space:nowrap;border-radius:20px!important;
        transition:transform .16s,background .16s
      }
      @media(max-width:360px){#dcbpv-native-editor .repley_add{margin-left:auto!important}}
      #dcbpv-native-editor .repley_add:enabled{
        background:linear-gradient(145deg,#3572dc,#3154d9);box-shadow:inset 0 1px #ffffff59,0 3px 8px #1848b329
      }
      #dcbpv-native-editor .repley_add:not(:disabled):hover{background:#2449bc;transform:translateY(-1px)}
      #dcbpv-native-editor .repley_add:not(:disabled):active{transform:translateY(1px)}
      #dcbpv-native-editor .repley_add:focus-visible{outline:3px solid #7ba7fa;outline-offset:2px}
      #dcbpv-selection{position:relative;order:3;display:flex;gap:10px;align-items:center;flex-wrap:wrap;overflow-wrap:anywhere;padding:10px;margin:8px 0;border:1px solid #a9bee7;border-radius:12px;background:#eef4ff}
      #dcbpv-selection[hidden]{display:none}
      #dcbpv-selection-preview{display:flex;gap:6px;flex-shrink:0}
      #dcbpv-selection-preview img{width:64px;height:64px;object-fit:contain;border-radius:8px}
      #dcbpv-selection-preview .dcbpv-textcon{display:grid;place-items:center;box-sizing:border-box;width:72px;min-height:72px;padding:7px;border-radius:10px;white-space:pre-wrap;overflow-wrap:anywhere;font-weight:700;font-size:14px;text-align:center}
      #dcbpv-selection-copy{flex:1;min-width:90px;padding-right:24px}#dcbpv-selection-copy small{display:block;margin-top:5px}
      #dcbpv-selection>button{position:absolute;top:4px;right:4px;padding:0!important;width:28px;min-height:28px!important;font-size:20px}
      #dcbpv-selection button,#dcbpv-picker-header button{border:1px solid #a9bee7;border-radius:8px;background:#fff;color:#253047;padding:8px 12px;min-height:36px;cursor:pointer}
      #dcbpv-editor-surface.dcbpv-has-media textarea[id^=memo_]{display:none!important}
      #dcbpv-picker-header{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-shrink:0;padding:4px 0 12px;border-bottom:1px solid #d8e1ef}
      #dcbpv-picker-header[hidden]{display:none}
      #dcbpv-picker-header strong{font-size:17px}#dcbpv-picker-header small{display:block;margin-top:4px;color:#64748b}#dcbpv-picker-header button{flex-shrink:0;white-space:nowrap}
      html.dcbpv-picking,html.dcbpv-picking body{height:100%!important}
      #dcbpv-editor-surface.dcbpv-picking{
        position:fixed;left:var(--editor-x);top:var(--editor-y);width:var(--editor-width);
      }
      #dcbpv-picker-dialog{
        box-sizing:border-box;inset:0;margin:auto;width:min(612px,calc(100% - 20px));max-width:none;
        height:min(var(--picker-height,420px),calc(100% - 20px));max-height:none;
        border:1px solid var(--line);border-radius:18px;padding:14px;overflow:hidden;contain:layout paint;
        background:var(--paper);color:inherit;box-shadow:inset 0 1px #def0ff70,0 12px 54px #0a19353b
      }
      @media(prefers-reduced-transparency:no-preference){
        #dcbpv-picker-dialog{
          background:linear-gradient(124deg,#acd6ff1c,transparent 60%),color-mix(in srgb,var(--paper) 93%,transparent);
          backdrop-filter:blur(18px) saturate(135%)
        }
      }
      #dcbpv-picker-dialog[open]{display:flex;flex-direction:column;gap:10px}
      #dcbpv-picker-dialog::backdrop{background:#101a3029}
      #dcbpv-picker-dialog #dcbpv-picker-header{border-color:var(--line)}
      #dcbpv-picker-dialog #dcbpv-picker-header button{border-radius:12px;border-color:var(--line)}
      #dcbpv-picker-dialog #dcbpv-picker-loading{overflow:auto;color:var(--muted)}
      #dcbpv-editor-surface.dcbpv-picking :is(#div_con,#div_txtcon):not(#dcbpv-picker-dialog *){visibility:hidden!important}
      #dcbpv-picker-dialog > :is(#div_con,#div_txtcon){position:relative!important;inset:auto!important;transform:none!important;min-width:0!important;height:auto!important;float:none!important;box-sizing:border-box!important;width:100%!important;max-width:100%!important;min-height:0!important;max-height:none!important;flex:1;overflow:auto!important;margin:0!important;border:0!important;box-shadow:none!important;overscroll-behavior:contain}
      #dcbpv-picker-dialog #div_con :is(.inner,.pop_content,.dccon_list_box,.dcconlist,.dccon_tab_btnbox,.dccon_listbox){
        position:relative!important;inset:auto!important;transform:none!important;float:none!important;min-width:0!important
      }
      #dcbpv-editor-surface.dcbpv-picking .dcbpv-picker-panel :is(.inner,.pop_content,.dccon_list_box,.dcconlist,.dccon_list,.dccon_listbox,.txt_dccon_box){box-sizing:border-box!important;width:auto!important;max-width:100%!important;height:auto!important;max-height:none!important;overflow:visible!important}
      #dcbpv-editor-surface.dcbpv-picking .img_dccon{max-width:100%}#dcbpv-editor-surface.dcbpv-picking .img_dccon img{max-width:100%;object-fit:contain}
      #dcbpv-editor-surface.dcbpv-picking .dccon_tab_btnbox{display:flex!important;align-items:center;gap:4px;width:100%!important;height:auto!important;min-height:44px;overflow:visible;float:none!important}
      #dcbpv-editor-surface.dcbpv-picking .tab_btnlist{display:flex;flex-wrap:wrap;flex:1;min-width:0;width:auto!important;height:auto!important;gap:4px;padding:4px!important;margin:0;list-style:none}
      #dcbpv-editor-surface.dcbpv-picking .tab_btnlist li,#dcbpv-editor-surface.dcbpv-picking .dccon_btn{width:40px!important;height:40px!important;float:none!important}
      #dcbpv-editor-surface.dcbpv-picking .dccon_btn img{max-width:100%;max-height:100%;object-fit:contain}
      #dcbpv-editor-surface.dcbpv-picking .tab_btnlist .frame{inset:0!important;box-sizing:border-box;width:40px!important;height:40px!important;pointer-events:none}
      #dcbpv-editor-surface.dcbpv-picking :is(.btn_dccon_prev,.btn_dccon_next){position:static!important;flex:none;width:28px;height:40px}
      #dcbpv-editor-surface.dcbpv-picking .dccon_list{display:flex;flex-wrap:wrap;gap:6px;padding:4px!important;margin:0!important;list-style:none}
      #dcbpv-editor-surface.dcbpv-picking .dccon_list>li{float:none!important;margin:0!important}
      #dcbpv-editor-surface.dcbpv-picking .dccon_list>li.dccon_list_btm{width:100%!important}
      #dcbpv-editor-surface.dcbpv-picking .txt_dccon_box{display:grid;grid-template-columns:minmax(96px,112px) minmax(0,1fr);gap:10px;padding:8px!important}
      #dcbpv-editor-surface.dcbpv-picking .txt_dccon_box>.head{display:none}
      #dcbpv-editor-surface.dcbpv-picking .txtcon_box{margin:0!important;width:100%!important;height:auto!important;align-self:start}
      #dcbpv-editor-surface.dcbpv-picking .txtcon_box .coment_dccon_txt{box-sizing:border-box;width:100%!important;height:auto!important;aspect-ratio:1;border-radius:12px}
      #dcbpv-editor-surface.dcbpv-picking .color_section_box{display:flex;flex-direction:column;gap:12px;margin:0!important;width:auto!important;min-width:0}
      #dcbpv-editor-surface.dcbpv-picking .color_section{float:none!important;width:auto!important;margin:0!important}
      #dcbpv-editor-surface.dcbpv-picking .color_section h5{margin:0 0 6px;font-size:12px}
      #dcbpv-editor-surface.dcbpv-picking .color_options{display:flex;flex-wrap:wrap;gap:6px}
      #dcbpv-editor-surface.dcbpv-picking .btn_color{width:24px;height:24px;flex:none;margin:0!important;border-radius:6px}
      #dcbpv-editor-surface.dcbpv-picking :is(.txt_section_box,.txtareabox,.latest_section_box){grid-column:1/-1;width:auto!important;min-width:0;margin:0!important}
      #dcbpv-editor-surface.dcbpv-picking .latest{display:flex;flex-wrap:wrap;gap:6px;width:auto!important;height:auto!important}
      #dcbpv-editor-surface.dcbpv-picking .latest_section_box:has(.latest:empty){display:none}
      #dcbpv-editor-surface.dcbpv-picking #btn_txtcon_submit{position:sticky;bottom:0;min-height:42px;min-width:120px;border:0;border-radius:9px;background:#315bea;color:#fff;font-weight:700;cursor:pointer}
      #dcbpv-editor-surface.dcbpv-picking .txt_dccon_box>#btn_txtcon_submit{grid-column:1/-1;justify-self:end;margin:0!important}
      #dcbpv-editor-surface.dcbpv-picking #txtcon_input{
        display:block;box-sizing:border-box;width:100%!important;height:64px!important;min-height:56px!important;
        padding:10px 12px;border:1px solid var(--line);border-radius:10px;resize:vertical;
        font:14px/1.45 system-ui,sans-serif;background:var(--field);color:inherit
      }
      #dcbpv-editor-surface.dcbpv-picking #txtcon_input:focus{outline:2px solid #6894ff;outline-offset:-2px}
      #dcbpv-picker-dialog{bottom:clamp(0px,var(--picker-offset,0px),calc(100% - var(--picker-height,420px) - 20px))}
      #dcbpv-picker-loading{padding:20px 8px;text-align:center;color:#64748b}#dcbpv-picker-loading[hidden]{display:none}
      #dcbpv-picker-loading>span:not([hidden]){display:flex;justify-content:center;flex-wrap:wrap;gap:8px;margin-top:10px}
      #dcbpv-picker-loading button{cursor:pointer;padding:6px 12px;border:1px solid #a9bee7;border-radius:8px}
      .dcbpv-editor-dark {#dcbpv-selection{background:#1c2d49;border-color:#516a91}#dcbpv-selection button,#dcbpv-picker-header button{background:#24344e;color:#e2e8f0}#dcbpv-picker-header small{color:#a8b9d3}#dcbpv-editor-surface.dcbpv-picking .dcbpv-picker-panel{background:#1e293b;color:#e2e8f0}}
      @media(prefers-reduced-motion:reduce){#dcbpv-native-editor .repley_add{transition:none!important;transform:none!important}}
      #dcbpv-native-editor .cmt_cont_bottm{height:auto!important;min-height:34px!important}
      #dcbpv-native-editor .repley_add,#dcbpv-delete-confirm button{padding:7px 16px;border:0;border-radius:6px;background:#315bea;color:#fff;cursor:pointer}
      #dcbpv-native-editor button:disabled,#dcbpv-delete-confirm button:disabled{opacity:.5;cursor:default}
      #dcbpv-delete-confirm{padding:10px;margin-top:8px;border:1px solid #94a3b8;border-radius:6px}
      #dcbpv-delete-confirm[hidden]{display:none}
      #dcbpv-delete-confirm input{box-sizing:border-box;max-width:100%;padding:6px;margin:6px 0}
      html.dcbpv-editor-dark{color-scheme:dark}
      .dcbpv-editor-dark #dcbpv-editor-surface{
        color:#e2e8f0;--paper:#1e293b;--field:#324259;--line:#424a58;--tool:#e3edff;--muted:#b0bfd6;--warn:#ffb7bd
      }
      #dcbpv-native-editor :is(.cmt_txt_cont,.cmt_write,.user_info_input,.fl){color:inherit!important}
    `;
    doc.head.appendChild(style);
    // The gallery theme can differ from the OS preference inside the frame.
    const syncTheme = () => doc.documentElement.classList.toggle('dcbpv-editor-dark', getComputedStyle(frame).colorScheme === 'dark');
    syncTheme();
    const themeChanges = new MutationObserver(syncTheme);
    themeChanges.observe(document.documentElement, {attributes:true, attributeFilter:['data-theme','data-dcb-gallery-theme']});
    themeChanges.observe(document.body, {attributes:true, attributeFilter:['class']});
    themeChanges.observe(document.head, {childList:true});
    // Keep CAPTCHA refresh and nickname controls. Only unrelated post actions
    // (vote+submit) are hidden; native security listeners stay attached.
    box.querySelectorAll('.repley_add_vote,.btn_dccon_guide').forEach(node => node.style.setProperty('display', 'none', 'important'));
    button.textContent='댓글 등록';button.setAttribute('aria-label','댓글 등록');
    const tools=box.querySelector('.dccon_guidebox');
    let toolbar=box.querySelector('.cmt_cont_bottm');
    if(!toolbar){toolbar=doc.createElement('div');toolbar.className='cmt_cont_bottm';(box.querySelector('.cmt_txt_cont')||box).append(toolbar);}
    if(tools)toolbar.append(tools);
    toolbar.append(button); // Same-document moves retain native security listeners.
    const counter=doc.createElement('small');counter.textContent=`${input.value.length} / ${maxLength}자`;
    const inlineStatus=doc.createElement('span');inlineStatus.id='dcbpv-inline-status';inlineStatus.setAttribute('aria-live','polite');
    counter.id='dcbpv-counter';
    input.setAttribute('aria-describedby',counter.id);
    toolbar.insertBefore(inlineStatus,button);
    toolbar.insertBefore(counter,button);
    const selection=doc.createElement('div');selection.id='dcbpv-selection';selection.hidden=true;surface.append(selection);
    selection.setAttribute('role','status');selection.setAttribute('aria-live','polite');
    const selectedPreview=doc.createElement('div');selectedPreview.id='dcbpv-selection-preview';
    const selectedCopy=doc.createElement('div');selectedCopy.id='dcbpv-selection-copy';
    const selectedLabel=doc.createElement('strong'),selectedHint=doc.createElement('small'),clearSelection=doc.createElement('button');
    clearSelection.type='button';clearSelection.textContent='×';clearSelection.setAttribute('aria-label','첨부 취소');clearSelection.title='첨부 취소';selectedCopy.append(selectedLabel,selectedHint);selection.append(selectedPreview,selectedCopy,clearSelection);
    const showSelection=()=>{
      const media=session.mediaDrafts.get(session.target);selection.hidden=!media;surface.classList.toggle('dcbpv-has-media',!!media);selectedPreview.replaceChildren();
      selectedLabel.textContent=media?.kind==='dccon'?`디시콘 ${media.details.length}개 첨부`:media?'글자콘 첨부':'';
      selectedHint.textContent=input.value?'콘만 등록됩니다. 첨부 취소 시 작성 중인 글로 돌아갑니다.':'댓글 등록을 누르면 전송됩니다.';
      if(media?.kind==='dccon')for(const src of media.assets){try{const url=new URL(src,win.location.href);if(!/^https?:$/.test(url.protocol)||!/^dcimg\d*\.dcinside\.com$/.test(url.hostname))continue;const image=doc.createElement('img');image.src=url.href;image.alt='선택한 디시콘';selectedPreview.append(image);}catch(_){}}
      else if(media){const card=doc.createElement('div');card.className='dcbpv-textcon';card.textContent=media.text;const color=value=>/^#?[0-9a-f]{6}$/i.test(value)?'#'+value.replace('#',''):'';card.style.backgroundColor=color(media.bg);card.style.color=color(media.color);selectedPreview.append(card);}
    };
    clearSelection.onclick=event=>{if(event.isTrusted&&!session.busy){session.mediaDrafts.delete(session.target);session.resetAuth();showSelection();resize();input.focus({preventScroll:true});}};
    // Keep the real memo, guest credentials and authentication UI mounted.
    // Move only the native chooser into a modal inside its delegated event root.
    const pickerDialog = doc.createElement('dialog');
    pickerDialog.id = 'dcbpv-picker-dialog';
    pickerDialog.setAttribute('aria-labelledby','dcbpv-picker-title');
    box.append(pickerDialog);
    let returnPoint;
    const pickerHeader=doc.createElement('div');pickerHeader.id='dcbpv-picker-header';pickerHeader.hidden=true;
    const pickerCopy=doc.createElement('div'),pickerTitle=doc.createElement('strong'),pickerHint=doc.createElement('small'),pickerBack=doc.createElement('button');
    pickerBack.type='button';pickerBack.textContent='닫기';pickerBack.setAttribute('aria-label','콘 선택 팝업 닫기');pickerCopy.append(pickerTitle,pickerHint);pickerHeader.append(pickerCopy,pickerBack);pickerTitle.id='dcbpv-picker-title';pickerDialog.append(pickerHeader);
    const pickerLoading=doc.createElement('div');pickerLoading.id='dcbpv-picker-loading';pickerLoading.hidden=true;pickerLoading.setAttribute('role','status');pickerLoading.textContent='디시콘 목록을 불러오는 중…';pickerDialog.append(pickerLoading);
    let lastPickerOpen=false,lastPickerHeight=0,pickerTimer;
    const listRequests=new Set();
    const pickerRequests=new Set();
    const recovery=doc.createElement('span');
    recovery.hidden=true;
    let listTrigger=null, pickerTrigger=null, parkedPanel=null;
    const thumbnails = new Map();
    let thumbnailGridChanged = true;
    const rememberThumbnail = img => {
      if (!img.complete || !img.naturalWidth || !img.src) return;
      thumbnails.delete(img.src);
      thumbnails.set(img.src, new WeakRef(img));
      if (thumbnails.size > 48) thumbnails.delete(thumbnails.keys().next().value);
    };
    doc.addEventListener('load', event => {
      const img=event.target;
      if (!img.matches?.('#div_con .img_dccon img')) return;
      const previous=thumbnails.get(img.src)?.deref();
      if (!previous || previous.isConnected) rememberThumbnail(img);
    }, true);
    function restorePickerThumbnails(panel) {
      let index = 0;
      for (const img of panel.querySelectorAll('.img_dccon img')) {
        if (index++ < 4 && img.fetchPriority !== 'high') img.fetchPriority = 'high';
        const previous = thumbnails.get(img.src)?.deref();
        // The site's package buttons own selection. Only reuse a discarded
        // image, so paging keeps the new button and its native click handler.
        if (previous && !previous.isConnected && previous.isEqualNode(img)) img.replaceWith(previous);
        else rememberThumbnail(img);
      }
    }
    function startPickerWait(){
      recovery.hidden=true;
      session.pickerPending=true;
      pickerLoading.textContent=session.pickerKind==='txtcon'?'글자콘 입력창을 여는 중…':'디시콘 목록을 불러오는 중…';
      pickerLoading.hidden=false;
      clearTimeout(pickerTimer);
      pickerTimer=setTimeout(()=>{
        if(frame.isConnected&&session.pickerPending)pickerNotice('선택창을 열지 못했습니다. 닫고 다시 누르거나 미리보기의 원문 보기를 이용해 주세요.');
      },15000);
    }
    // dccon.js uses these same targets for the package and recent tabs. Offer
    // the site's own reader only after an incomplete/empty package response.
    for(const [target,label] of [['icon','패키지 다시 불러오기'],['recent','최근 사용 목록 열기']]){
      const control=doc.createElement('button');
      control.type='button';control.textContent=label;
      control.onclick=event=>{
        event.preventDefault();event.stopPropagation();
        if(!event.isTrusted||recovery.hidden||session.pickerDismissed||session.pickerKind!=='dccon'
          ||session.busy||session.uncertain||pickerRequests.size||!box.contains(listTrigger)
          ||listTrigger.matches('.adult_fail,:disabled'))return;
        const panel=doc.getElementById('div_con');
        if(!panel||$(panel).data('target')!==listTrigger||typeof win.dccon_input_layer!=='function')return;
        startPickerWait();
        $(panel).data('tar',target);
        try{win.dccon_input_layer();}catch(_){pickerNotice('목록을 열지 못했습니다. 닫은 뒤 다시 시도해 주세요.');}
        syncPicker();resize();
      };
      recovery.append(control);
    }
    const offerNativeLists=()=>{
      const panel=doc.getElementById('div_con');
      recovery.hidden=!(panel&&listTrigger&&$(panel).data('target')===listTrigger
        &&typeof win.dccon_input_layer==='function'&&!listTrigger.matches('.adult_fail,:disabled'));
      if(!recovery.hidden)pickerLoading.append(recovery);
    };
    const pickerNotice=message=>{clearTimeout(pickerTimer);session.pickerPending=false;pickerLoading.textContent=message;pickerLoading.hidden=false;pickerHint.textContent='현재 미리보기에서 닫고 다시 선택할 수 있습니다.';};
    const isListRequest=settings=>{try{const u=new URL(settings.url,doc.URL);return u.origin===url.origin&&u.pathname==='/dccon/lists';}catch(_){return false;}};
    // Observe the site's request; do not replace its endpoint, credentials,
    // package cache or success callback. No response/token leaves this document.
    const nativeEvents=$(doc);
    if(typeof nativeEvents.on==='function'){
      nativeEvents.on('ajaxSend.dcbpvPicker',(_event,xhr,settings)=>{
        if(!isListRequest(settings))return;
        listRequests.add(xhr);
        // icon_list_ready prefetches the next page on this same endpoint.
        // Its callback only fills a cache and cannot open the native picker.
        const fields=new URLSearchParams(settings.data);
        const page=fields.get('page');
        if(fields.get('target')==='icon'&&page!==null&&Number.isInteger(win.page)&&Number(page)!==win.page)return;
        pickerRequests.add(xhr);
      });
      nativeEvents.on('ajaxComplete.dcbpvPicker',(_event,xhr,settings)=>{
        if(!isListRequest(settings))return;
        listRequests.delete(xhr);
        if(!pickerRequests.delete(xhr))return;
        if(!frame.isConnected||session.pickerDismissed||session.pickerKind!=='dccon')return;
        syncPicker();resize();
        if(xhr.status===0||xhr.status>=400)pickerNotice(`디시콘 목록 요청에 실패했습니다${xhr.status?` (HTTP ${xhr.status})`:''}. 자동 재시도하지 않습니다.`);
        else if(xhr.responseText==='not_login')pickerNotice('로그인이 필요한 목록입니다. 현재 작성 내용은 유지됩니다.');
        else if(xhr.responseText==='fail'||String(xhr.responseText||'').startsWith('false||'))pickerNotice('사이트에서 디시콘 목록 요청을 거절했습니다.');
        else {try{
          const data=JSON.parse(xhr.responseText);
          if(['icon','recent'].includes(data.target)&&!Object.prototype.hasOwnProperty.call(data,'list')){
            pickerNotice('사이트에서 올바른 디시콘 목록을 받지 못했습니다.');
            offerNativeLists();
          }
          else if(data.target==='recent'&&data.list===''){
            pickerNotice('최근 사용한 디시콘이 없습니다.');
            offerNativeLists();
          }else if(data.target==='icon'&&(data.list==null||data.list===''||Array.isArray(data.list)&&!data.list.length)){
            pickerNotice('사용 가능한 디시콘 목록이 없습니다.');
            offerNativeLists();
          }
        }catch(_){/* Native code owns parsing; an unknown response is not success. */}}
      });
    }
    // The native list's login confirmation redirects the editor document.
    // Keep that decision local to the picker; never replace the live composer.
    const nativeConfirm=win.confirm.bind(win);
    win.confirm=message=>{if(session.pickerOpen&&/로그인/.test(String(message))){pickerNotice('로그인이 필요한 목록입니다. 현재 작성 내용은 유지됩니다.');return false;}return nativeConfirm(message);};
    const publishPicker=(open,height=420)=>{height=Math.max(180,Math.min(620,Math.ceil(height)));if(open!==lastPickerOpen||(open&&height!==lastPickerHeight)){lastPickerOpen=open;lastPickerHeight=height;notify('picker',{open,height});}};
    const closePicker=()=>{clearTimeout(pickerTimer);session.pickerDismissed=true;session.pickerPending=false;for(const panel of doc.querySelectorAll('#div_con,#div_txtcon'))panel.style.display='none';syncPicker();resize();box.querySelector(session.pickerKind==='txtcon'?'.tx_txtcon':'.tx_dccon')?.focus({preventScroll:true});};
    pickerBack.onclick=closePicker;
    pickerDialog.addEventListener('cancel', event => { event.preventDefault(); closePicker(); });
    pickerDialog.addEventListener('click', event => {
      if (event.target !== pickerDialog) return;
      const r = pickerDialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) closePicker();
    });
    doc.addEventListener('click',event=>{
      const action=event.target.closest('a,button,[onclick]');
      if(session.pickerOpen&&action?.closest('#div_con,#div_txtcon')){
        const href=action.getAttribute('href')||'',handler=action.getAttribute('onclick')||'';
        if((href&&!/^#|^javascript:\s*(?:;|void\(0\);?)?$/i.test(href))||action.matches('.btn_my_dccon_edit')||/(?:window\.open|location\s*(?:\.|=))/.test(handler)){
          event.preventDefault();event.stopImmediatePropagation();pickerHint.textContent='외부 페이지 이동은 지원하지 않습니다. 이 팝업에서 콘을 선택해 주세요.';return;
        }
      }
      const trigger=event.target.closest('.tx_dccon,.tx_txtcon');if(!trigger||!box.contains(trigger)||!event.isTrusted)return;
      event.preventDefault(); // Native delegated selection still runs, without anchor navigation.
      if(session.busy||session.uncertain){event.preventDefault();event.stopImmediatePropagation();return;}
      session.pickerDismissed=false;
      session.pickerKind=trigger.matches('.tx_txtcon')?'txtcon':'dccon';
      pickerTrigger=trigger;
      // The native client parks its singleton in body while closed. Remember
      // only this document's unambiguous, hidden panel for this trusted click.
      const matches=doc.querySelectorAll(session.pickerKind==='txtcon'?'#div_txtcon':'#div_con');
      parkedPanel=matches.length===1&&matches[0].style.display==='none'
        &&(matches[0].parentElement===doc.body||box.contains(matches[0]))?matches[0]:null;
      startPickerWait();
      if(session.pickerKind==='dccon'){
        // Closing/reopening while the first request is pending must reuse it.
        // Otherwise native responses overwrite each other's package selection.
        if(pickerRequests.size)event.stopImmediatePropagation();
        listTrigger=trigger;
      }
      resize(); // Wait for the native click handler to finish.
      // Native delegated handler performs its single normal read; no extra fetch.
    },true);
    const syncPicker=()=>{
      // Some native handlers attach the chooser to the document before showing it.
      if(parkedPanel?.parentElement===doc.body&&parkedPanel.style.display!=='none'&&!parkedPanel.hidden){
        if(!session.pickerDismissed&&box.contains(pickerTrigger))pickerTrigger.after(parkedPanel);
        else parkedPanel.style.display='none';
      }
      if(session.picker?.parentElement===doc.body && session.picker!==parkedPanel &&
          session.picker.style.display!=='none' && !session.picker.hidden && !session.pickerDismissed){
        pickerDialog.append(session.picker);
      }
      const panels=[...box.querySelectorAll('#div_con,#div_txtcon')];
      // A late list response must not replace an already-open textcon editor.
      // Keep the native package cache; only hide the non-selected popup.
      for(const node of panels)if(session.pickerKind&&node.id!==(session.pickerKind==='txtcon'?'div_txtcon':'div_con')&&node.style.display!=='none')node.style.display='none';
      let panel=panels.find(node=>node.style.display!=='none'&&!node.hidden&&(!!node.style.display||win.getComputedStyle(node).display!=='none'))||null;
      if(session.pickerDismissed&&panel){panel.style.display='none';panel=null;}
      if(panel){session.pickerPending=false;clearTimeout(pickerTimer);}
      // Always pass a boolean force to DOMTokenList.toggle. An undefined
      // initial pickerOpen otherwise toggles the mask ON while resize treats
      // the picker as closed, repeatedly growing an invisible editor by 8px.
      const open=!!(panel||session.pickerPending||(!session.pickerDismissed&&session.pickerOpen&&!pickerLoading.hidden));
      if(panel?.id==='div_con' && (thumbnailGridChanged || session.picker!==panel)){
        thumbnailGridChanged=false;
        restorePickerThumbnails(panel);
      }
      // The native package callback can move the very same node back to the
      // trigger or reset its classes. Keep the original return point and focus.
      if(panel && panel===session.picker){
        if(panel.parentNode!==pickerDialog)pickerDialog.append(panel);
        if(!panel.classList.contains('dcbpv-picker-panel'))panel.classList.add('dcbpv-picker-panel');
      }
      if(panel===session.picker&&open===session.pickerOpen)return;
      if (session.picker !== panel) {
        session.picker?.classList.remove('dcbpv-picker-panel');
        if (returnPoint?.isConnected && session.picker?.parentNode === pickerDialog) returnPoint.replaceWith(session.picker);
        else returnPoint?.remove();
        if (panel) {
          returnPoint = doc.createComment('native picker position');
          panel.before(returnPoint);
          pickerDialog.append(panel);
          panel.classList.add('dcbpv-picker-panel');
        }
      }
      session.picker=panel;session.pickerOpen=open;pickerHeader.hidden=!open;pickerLoading.hidden=!session.pickerPending;surface.classList.toggle('dcbpv-picking',open);doc.documentElement.classList.toggle('dcbpv-picking',open);
      if (open && !pickerDialog.open) pickerDialog.showModal();
      if (!open && pickerDialog.open) pickerDialog.close();
      if(session.pickerPending){pickerTitle.textContent=session.pickerKind==='txtcon'?'글자콘 만들기':'디시콘 선택';pickerHint.textContent='원문 선택창을 기다리고 있습니다.';pickerBack.focus({preventScroll:true});}
      if(panel){session.pickerKind=panel.id==='div_txtcon'?'txtcon':'dccon';pickerTitle.textContent=session.pickerKind==='txtcon'?'글자콘 만들기':'디시콘 선택';pickerHint.textContent='선택한 콘을 작성창에서 확인한 후 등록하세요.';(session.pickerKind==='txtcon'?doc.getElementById('txtcon_input'):pickerBack)?.focus({preventScroll:true});}
      publishPicker(open,session.pickerPending?180:420);
    };
    doc.addEventListener('keydown',event=>{
      if(!session.pickerOpen)return;
      if(event.key==='Escape'&&!event.isComposing&&event.keyCode!==229){
        event.preventDefault();event.stopImmediatePropagation();
        if(!event.repeat)closePicker();
      }
      if(event.key==='Tab'){const nodes=[...pickerDialog.querySelectorAll('button,input,textarea,select,a[href],[tabindex="0"]')].filter(node=>!node.disabled&&node.getClientRects().length);const first=nodes[0],last=nodes[nodes.length-1];if(event.shiftKey&&doc.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&doc.activeElement===last){event.preventDefault();first?.focus();}}
    },true);
    // Capture native selection before its delegated handler can submit/retry.
    doc.addEventListener('click',event=>{
      const icon=event.target.closest('.img_dccon'),textButton=event.target.closest('#btn_txtcon_submit');
      if((!icon&&!textButton)||!box.contains(event.target))return;
      event.preventDefault();event.stopImmediatePropagation();
      if(!event.isTrusted||session.busy||session.uncertain)return;
      if(icon){
        const packageId=icon.getAttribute('package_idx'),detail=icon.getAttribute('detail_idx');
        if(!/^[1-9]\d*$/.test(packageId||'')||!/^[1-9]\d*$/.test(detail||'')){notify('auth',{message:'이 디시콘은 원문에서 확인해 주세요.'});return;}
        const asset=icon.querySelector('img,video')?.getAttribute('src')||'';
        const double=!!doc.getElementById('double_dcon')?.checked,old=session.mediaDrafts.get(session.target);
        const media=double&&old?.kind==='dccon'&&old.details.length===1?{...old,packages:[...old.packages,packageId],details:[...old.details,detail],assets:[...old.assets,asset]}:{kind:'dccon',packages:[packageId],details:[detail],assets:[asset],double,big:!!doc.getElementById('big_dcon')?.checked};
        session.mediaDrafts.set(session.target,media);
        if(!double||media.details.length===2)doc.getElementById('div_con').style.display='none';
      }else{
        const panel=textButton.closest('#div_txtcon');
        const field=panel?.querySelector('#txtcon_input');
        if(!field?.value.trim()){pickerHint.textContent='첨부할 글자콘 내용을 입력해 주세요.';field?.focus();return;}
        // Read the active panel, using the same selected swatches and defaults
        // as the native txtcon client. No globals or hidden duplicate IDs.
        const sections=panel.querySelectorAll('.txt_dccon_box .color_section');
        const selectedColor=(section,fallback)=>section?.querySelector('.btn_color[aria-pressed="true"]')?.dataset.color||fallback;
        const bg=selectedColor(sections[0],'3b4890'),color=selectedColor(sections[1],'ffffff');
        if(!/^[0-9a-f]{6}$/i.test(bg)||!/^[0-9a-f]{6}$/i.test(color)){pickerHint.textContent='글자콘 색상을 다시 선택해 주세요.';return;}
        session.mediaDrafts.set(session.target,{kind:'txtcon',text:field.value,bg,color});
        panel.style.display='none';doc.body.append(panel);
        closePicker();
      }
      session.resetAuth();showSelection();syncPicker();resize();if(!session.picker)button.focus({preventScroll:true});else pickerHint.textContent='더블콘에 사용할 디시콘을 하나 더 선택하세요.';
    },true);
    const sendDraft = () => {
      counter.textContent=`${input.value.length} / ${maxLength}자`;
      counter.toggleAttribute('data-near-limit', input.value.length >= maxLength - 20);
      session.drafts.set(session.target, input.value);
      if(input.dataset.dcbpvTarget!==session.target)input.dataset.dcbpvTarget=session.target;
      notify('draft', { draft: input.value, target: session.target });
    };
    input.addEventListener('input', sendDraft);
    box.addEventListener('keydown', event => {
      if (event.key === 'Enter') event.stopPropagation();
      if (event.key === 'Escape' && !event.isComposing && event.keyCode!==229 && !event.repeat && !event.defaultPrevented) {
        event.preventDefault();
        notify('escape');
      }
    });
    let lastHeight = 0, resizing = false, resizeFrame = 0, authWatch = 0, disposed = false, lastMetadata = '', metadataDirty = false, authDiscoveryDirty = true;
    const expose = node => {
      if (!node.classList.contains('dcbpv-native-auth')) node.classList.add('dcbpv-native-auth');
      // comment.js v261029 places Turnstile beside the submit button. The
      // editor is already exposed; masking its siblings hides memo and toolbar.
      if (surface.contains(node)) {
        for(let parent=node.parentElement;parent&&parent!==surface;parent=parent.parentElement)if(parent.classList.contains('dcbpv-auth-path'))parent.classList.remove('dcbpv-auth-path');
        return;
      }
      for (let parent = node.parentElement; parent && parent !== doc.body && parent !== surface; parent = parent.parentElement) {
        if (!parent.classList.contains('dcbpv-auth-path')) parent.classList.add('dcbpv-auth-path');
      }
    };
    const resize = () => {
      if (disposed || !frame.isConnected || resizing) return;
      resizing = true;
      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = 0;
        resizing = false;
        if (!frame.isConnected) { observer.disconnect(); sizeObserver.disconnect(); return; }
        syncPicker();
        if (win.ts_cmt?.box) expose(win.ts_cmt.box);
        const selectText=session.picker?.id==='div_txtcon'&&session.picker.querySelector('#btn_txtcon_submit');
        if(selectText&&selectText.textContent!=='작성창에 첨부')selectText.textContent='작성창에 첨부';
        if (authDiscoveryDirty) {
          authDiscoveryDirty = false;
          doc.querySelectorAll('body > div').forEach(node => {
            if (node !== surface && node.querySelector('iframe[src*="recaptcha/"]')) expose(node);
          });
        }
        if(session.picker){
          const panel=session.picker,top=panel.getBoundingClientRect().top;
          const bottom=Math.max(top,...[...panel.children].filter(node=>!['absolute','fixed'].includes(win.getComputedStyle(node).position)).map(node=>node.getBoundingClientRect().bottom));
          publishPicker(true,bottom-top+pickerHeader.getBoundingClientRect().height+30);
        }else if (!session.pickerOpen) {
          const bottoms = [surface, ...doc.querySelectorAll('.dcbpv-native-auth')].map(node => {
            const rect = node.getBoundingClientRect();
            return rect.width && rect.height ? rect.bottom : 0;
          });
          const height = Math.max(140, Math.ceil(Math.max(...bottoms)) + 8);
          if (height !== lastHeight && height < 2000) { lastHeight = height; notify('size', { height }); }
        }
        // Native comments can finish loading after the iframe load event.
        // Publish only changed, non-secret metadata; never reload the editor.
        if (metadataDirty && session.metadata && !session.pickerOpen) {
          metadataDirty = false;
          if (!session.records) session.targets = nativeTargets();
          const metadata = session.metadata(), serialized = JSON.stringify(metadata);
          if (serialized !== lastMetadata) { lastMetadata = serialized; notify('metadata', {metadata}); }
        }
      });
    };
    // Hidden article/advertisement mutations must not repeatedly lay out the
    // editor or rescan all comments. Keep comment metadata separate from UI size.
    const commentScope='.comment_wrap,.cmt_list,.reply_list,.cmt_info[data-no],.reply_info[data-no]';
    const observer = new MutationObserver(mutations => {
      let needsResize=false;
      for (const mutation of mutations) {
        const target=mutation.target.nodeType===1?mutation.target:mutation.target.parentElement;
        if (!target) continue;
        if(mutation.type==='childList' && target.closest('#div_con'))thumbnailGridChanged=true;
        if (surface.contains(target)||target===parkedPanel||target===session.picker) { needsResize=true; continue; }
        if (target.closest(commentScope)) metadataDirty=true;
        if (target.closest('.dcbpv-native-auth,.dcbpv-auth-path')) needsResize=true;
        if (mutation.type==='childList') {
          for (const node of [...mutation.addedNodes,...mutation.removedNodes]) {
            if (node.nodeType!==1) continue;
            if (node.matches(commentScope)||node.querySelector(commentScope)) metadataDirty=true;
            if (node.matches('iframe')||node.querySelector('iframe[src*="recaptcha/"]')) authDiscoveryDirty=true;
          }
        } else if (mutation.attributeName==='src'&&target.matches('iframe')) authDiscoveryDirty=true;
      }
      if (needsResize||metadataDirty||authDiscoveryDirty) resize();
    });
    observer.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden', 'src', 'data-my', 'title'] });
    const sizeObserver = new ResizeObserver(resize);
    sizeObserver.observe(surface);
    win.addEventListener('resize', resize);
    const dispose=()=>{
      if(disposed)return;disposed=true;
      session.cancelReceiptCheck?.();
      clearTimeout(pickerTimer);clearInterval(authWatch);cancelAnimationFrame(resizeFrame);
      themeChanges.disconnect();observer.disconnect();sizeObserver.disconnect();win.removeEventListener('resize',resize);
      nativeEvents.off?.('.dcbpvPicker');
      for(const xhr of listRequests)xhr.abort?.();listRequests.clear();
      pickerRequests.clear();
      frame.removeEventListener('dcbpv-compose-dispose',dispose);
      win.removeEventListener('pagehide',dispose);
    };
    frame.addEventListener('dcbpv-compose-dispose',dispose,{once:true});
    win.addEventListener('pagehide',dispose,{once:true});
    const nativeOwned = () => value('member_division') === 'Y' ? [...doc.querySelectorAll('.cmt_mdf_del[data-my="Y"][re_no]')]
      .filter(node => node.querySelector('.btn_cmt_delete')).map(node => node.getAttribute('re_no')) : [];
    session.metadata = () => ({ ok: true, maxLength, inlineCounter:true, member: value('member_division') === 'Y', targets: session.targets,
      owned: [...new Set([...nativeOwned(), ...session.owned.keys(), ...(session.records || []).filter(row => value('member_division') === 'Y' && row.my_cmt === 'Y' && row.del_btn === 'Y').map(row => String(row.no))])].filter(id=>!session.deleted.has(id)),
      dates: session.records ? session.records.map(row => ({id:String(row.no),date:String(row.reg_date || '')}))
        : [...doc.querySelectorAll('.cmt_info[data-no],.reply_info[data-no]')].map(row=>{const time=row.querySelector('.date_time');return {id:row.dataset.no,date:time?.getAttribute('title')||time?.textContent||''};}) });
    session.resetAuth = () => {
      if (session.widget != null) { try { win.grecaptcha.reset(session.widget); } catch (_) {} }
      session.captchaMode = ''; session.captchaScope = '';
      authHost.hidden = true;
    };
    session.select = (target = '', draft) => {
      if (session.busy || session.uncertain) return fail('busy');
      if (target && !session.targets.some(row => row.id === target)) return fail('target');
      sendDraft();
      session.target = target;
      showSelection();
      box.querySelectorAll('.tx_dccon').forEach(control=>{const parent=session.targets.find(row=>row.id===target)?.parent;if(parent){control.setAttribute('r_idx',parent);control.setAttribute('reply_no',target);}else{control.removeAttribute('r_idx');control.removeAttribute('reply_no');}});
      doc.querySelectorAll('#div_con,#div_txtcon').forEach(panel=>panel.style.display='none');
      input.value = typeof draft === 'string' ? draft : session.drafts.get(target) || '';
      session.resetAuth();
      deleteBox.hidden = true;
      sendDraft(); resize();
      return session.metadata();
    };
    session.showCaptcha = async (mode, scope, media = false) => {
      // Official dccon/txtcon clients use the legacy pair, unlike text comments.
      const v3Key=media?'6Lc-Fr0UAAAAAOdqLYqPy53MxlRMIXpNXFvBliwI':win.dc_rc_new_v3;
      const v2Key=media?'6LcJyr4UAAAAAOy9Q_e9sDWPSHJ_aXus4UnYLfgL':win.dc_rc_new_v2;
      session.captchaV3Key=v3Key;
      if(mode==='v3' && (session.widget!=null || (win.grecaptcha && (session.loadedCaptchaMode!=='v3'||session.loadedCaptchaKey!==v3Key))))mode='v2';
      session.captchaMode = mode; session.captchaScope = scope; authHost.hidden = false;
      if (mode === 'v3') {
        if(!v3Key){notify('auth',{message:'사이트 인증 키를 확인하지 못했습니다. 원문에서 확인해 주세요.'});return;}
        if(!win.grecaptcha?.execute){
          try{await new Promise((resolve,reject)=>{const script=doc.createElement('script');script.src=`https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(v3Key)}`;script.onload=resolve;script.onerror=reject;doc.head.appendChild(script);});session.loadedCaptchaMode='v3';session.loadedCaptchaKey=v3Key;}
          catch(_){notify('auth',{message:'추가 인증을 불러오지 못했습니다. 연결을 확인해 주세요.'});return;}
        }
        notify('auth', { message: '추가 인증이 필요합니다. 등록 또는 삭제 확인 버튼을 다시 누르면 사이트 인증 후 한 번 전송합니다.' }); return;
      }
      if (!v2Key) { notify('auth', { message: '사이트 인증 키를 확인하지 못했습니다. 원문에서 확인해 주세요.' }); return; }
      try {
        if (!win.grecaptcha?.render) {
          await new Promise((resolve, reject) => {
            const script = doc.createElement('script');
            script.src = 'https://www.google.com/recaptcha/api.js?render=explicit';
            script.onload = resolve; script.onerror = reject; doc.head.appendChild(script);
          });
          for (let i=0; i<50 && !win.grecaptcha?.render; i++) await new Promise(resolve=>setTimeout(resolve,100));
        }
        if(session.widget!=null&&session.widgetKey!==v2Key){win.grecaptcha.reset(session.widget);session.widget=null;authHost.replaceChildren();}
        session.widgetKey=v2Key;
        if (session.widget == null) session.widget = win.grecaptcha.render(authHost, {sitekey:v2Key, size:'compact',
          callback:()=>notify('auth',{message:'인증 완료'}),
          'expired-callback':()=>notify('auth',{message:'인증이 만료됐습니다. 인증 영역에서 다시 확인해 주세요.'})});
        else win.grecaptcha.reset(session.widget);
        resize();
      } catch (_) { notify('auth', {message:'인증 화면을 불러오지 못했습니다. 연결을 확인하거나 원문에서 인증해 주세요.'}); }
    };
    session.authFields = async (scope, action) => {
      if (!session.captchaMode || session.captchaScope !== scope) return {};
      if (session.captchaMode === 'v2') {
        const token = win.grecaptcha?.getResponse(session.widget);
        return token ? {'g-recaptcha-response':token} : null;
      }
      if (!win.grecaptcha?.execute || !session.captchaV3Key) return null;
      if(win.grecaptcha.ready)await new Promise(resolve=>win.grecaptcha.ready(resolve));
      const token = await win.grecaptcha.execute(session.captchaV3Key,{action});
      return token ? {'g-recaptcha-token':token} : null;
    };
    session.openDelete = target => {
      if (session.busy || !session.metadata().owned.includes(target)) return fail('ownership');
      session.resetAuth();
      deleteBox.replaceChildren(); deleteBox.hidden = false;
      const notice = doc.createElement('p');
      notice.textContent = win.chk_notice_comment_avoid?.(target)
        ? `이 댓글을 삭제할까요? ${value('notice_comment_del_avoid_msg') || '공지 댓글 삭제에 따른 갤러리 제한이 적용될 수 있습니다.'}` : '내 댓글을 삭제할까요?';
      const secret = doc.createElement('input'); secret.type='password'; secret.autocomplete='off'; secret.placeholder='댓글 비밀번호'; secret.setAttribute('aria-label','삭제할 댓글 비밀번호');
      const guest = session.owned.has(target) && session.owned.get(target) != null;
      secret.hidden = !guest; secret.value = guest ? session.owned.get(target) : '';
      const confirm = doc.createElement('button'); confirm.type='button'; confirm.textContent='삭제 확인'; confirm.dataset.dcbpvDeleteConfirm='1';
      const cancel = doc.createElement('button'); cancel.type='button'; cancel.textContent='취소'; cancel.onclick=()=>{if(!session.busy){deleteBox.hidden=true;session.resetAuth();resize();}};
      confirm.addEventListener('click',async event=>{
        if (!event.isTrusted || session.busy || confirm.disabled) return;
        session.busy=true; confirm.disabled=true; button.disabled=true; cancel.disabled=true; notify('submitting',{operation:'delete'});
        let result;
        try { result=await previewCommentInPage({...request,operation:'delete-submit',target,activation:event,password:secret.value}); }
        catch (_) { result=fail('uncertain'); }
        session.busy=false; button.disabled=session.uncertain; cancel.disabled=false;
        confirm.disabled=result.code==='uncertain';
        if(result.ok){deleteBox.hidden=true;session.owned.delete(target);session.deleted.add(target);session.resetAuth();}
        if(result.comments) session.acceptRecords(result.comments);
        notify('result',{result:{...result,operation:'delete',...session.metadata(),ok:result.ok}});
        if(result.captcha) await session.showCaptcha(result.captcha,`delete:${target}`);
        resize();
      });
      deleteBox.append(notice,secret,confirm,cancel); resize(); return session.metadata();
    };
    session.acceptRecords = records => {
      session.records=records;
      const valid=records.filter(row=>/^[1-9]\d*$/.test(String(row.no)) && row.del_yn!=='Y' && !/삭제된 댓글/.test(row.memo||''));
      const counts=new Map();
      for(const row of valid){const id=String(row.no);counts.set(id,(counts.get(id)||0)+1);}
      session.targets=valid.map(row=>({id:String(row.no),parent:Number(row.depth)>0?String(row.c_no):String(row.no)}))
        .filter(row=>/^[1-9]\d*$/.test(row.parent)&&counts.get(row.id)===1&&counts.get(row.parent)===1);
    };
    button.addEventListener('click', async event => {
      const nativeRejected=event.defaultPrevented;
      event.preventDefault(); event.stopImmediatePropagation();
      if(!event.isTrusted || button.disabled || session.pickerOpen || session.busy || session.uncertain) return;
      sendDraft();
      const media=session.mediaDrafts.get(session.target);
      if(media?.kind==='dccon'&&media.double&&media.details.length!==2){notify('auth',{message:'더블콘은 디시콘 2개를 선택해 주세요.'});return;}
      if(!media&&(nativeRejected || !doc.service_code)){notify('result',{result:fail('authentication')});return;}
      session.busy=true; button.disabled=true; input.readOnly=true; notify('submitting');
      const submittedPassword=password?.value||'';
      let result;
      try {result=await previewCommentInPage({...request,operation:'submit',target:session.target,activation:event,memo:input.value,media,name:value(`name_${no}`)||'',password:submittedPassword});}
      catch(_){result=fail('uncertain');}
      // Keep this submission's target, draft and guest password together until
      // the acknowledged comment is visible. This control can only read.
      while(result.code==='receipt-pending' && session.verifyReceipt && !disposed){
        const check=doc.createElement('button');
        check.type='button';check.textContent='등록 결과 확인';
        toolbar.append(check);
        notify('auth',{message:result.readFailed?'목록 조회에 실패했습니다. 등록 결과를 다시 확인해 주세요.':'등록 응답을 받았습니다. 목록에 반영되면 등록 결과를 확인해 주세요.'});
        const requested=await new Promise(resolve=>{
          session.cancelReceiptCheck=()=>resolve(false);
          check.onclick=click=>{if(click.isTrusted)resolve(true);};
        });
        session.cancelReceiptCheck=null;check.remove();
        if(!requested||disposed)return;
        notify('auth',{message:'등록된 댓글을 확인하는 중…'});
        result=await session.verifyReceipt(AbortSignal.timeout(6000));
      }
      session.verifyReceipt=null;
      if(disposed||!frame.isConnected)return;
      session.busy=false; input.readOnly=false;
      session.uncertain=result.code==='uncertain'; button.disabled=session.uncertain;
      if(result.ok){
        session.imageRequired = false;
        session.mediaDrafts.delete(session.target);showSelection();
        if(media?.kind==='txtcon')win.txtcon_recent_add?.(media.text);
        if(media?.kind==='dccon')win.recent_list='';
        session.owned.set(result.addedId,password ? submittedPassword : null);
        session.drafts.delete(session.target); session.target=''; input.value=''; session.drafts.set('','');
        session.resetAuth();
        const code = imageChallenge();
        if (code) { code.value = ''; win.kcaptcha_init?.(no); }
        input.focus({preventScroll:true});
      }
      if(result.comments)session.acceptRecords(result.comments);
      if(!result.ok&&session.widget!=null){try{win.grecaptcha.reset(session.widget);}catch(_){}}
      notify('result',{result:{...result,...session.metadata(),ok:result.ok}});
      sendDraft();
      if(result.captcha)await session.showCaptcha(result.captcha,`submit:${session.target}`,!!media);
      resize();
    });
    if(request.target)session.select(request.target,request.draft);
    sendDraft();resize();
    // Native authentication routines fetch only challenges, never submit here.
    // A site's challenge loader can throw independently of the valid editor.
    // Preserve the form and report it; submission still requires authentication.
    let prepareAuthError='';
    try { if (imageChallenge()) win.kcaptcha_init?.(no); }
    catch (_) { prepareAuthError='이미지 인증을 불러오지 못했습니다. 인증 새로고침 버튼으로 다시 시도해 주세요.';notify('auth',{message:prepareAuthError}); }
    try { if(hasChallenge&&!challengeReady())win.ts_cmt_load?.(); }
    catch (_) { prepareAuthError='사이트 인증을 불러오지 못했습니다. 작성 내용은 유지됩니다.';notify('auth',{message:prepareAuthError}); }
    if(hasChallenge){
      let previous='';
      authWatch=setInterval(()=>{
        if(!frame.isConnected){dispose();return;}
        const status=win.ts_cmt?.st;
        if(status===previous)return;previous=status;resize();
        const message={interactive:'사람인지 확인하는 인증 영역을 직접 완료해 주세요.',expired:'인증이 만료됐습니다. 인증 영역에서 다시 확인해 주세요.',error:'사이트 인증을 불러오지 못했습니다. 연결을 확인하거나 원문에서 인증해 주세요.',ok:'인증 완료'}[status];
        if(message)notify('auth',{message,passive:true});
      },500);
    }
    const initialMetadata=session.metadata();
    lastMetadata=JSON.stringify(initialMetadata);
    return {...initialMetadata,authMessage:prepareAuthError};
  }

  const deleting = request.operation === 'delete-submit';
  const media=request.media;
  const session = frame.__dcbpvEditor;
  if ((!deleting && request.operation !== 'submit') || !request.activation?.isTrusted || !session) return fail('unavailable');
  if (!deleting && !challengeReady()) return fail('authentication');
  if (!deleting && !media && (!request.memo?.trim() || request.memo.length > maxLength)) return fail('input');
  if(media && (media!==session?.mediaDrafts.get(request.target||'') || !['dccon','txtcon'].includes(media.kind)))return fail('input');
  const target = request.target ? uniqueTargets.find(t => t.id === request.target) : null;
  if (!deleting && request.target && !target) return fail('target');
  if (deleting && !session.metadata().owned.includes(request.target)) return fail('ownership');
  const suffix = no; // One native editor stays mounted through all reply modes.
  const hasName = !!doc.getElementById(`name_${suffix}`);
  const hasPassword = !!doc.getElementById(`password_${suffix}`);
  const useGallNickname = value(request.target ? 'use_gall_nick_reply' : 'use_gall_nick') === 'Y';
  if (!deleting && ((hasName && !useGallNickname && !request.name?.trim()) || (hasPassword && request.password?.length < 2))) return fail('input');
  const imageField = !deleting && imageChallenge();
  const imageCode = imageField ? imageField.value.trim() : '';
  if (imageField && !imageCode) {
    imageField.focus();
    return fail('image-captcha');
  }
  if (!deleting && session.imageRequired && !imageField) return fail('image-unavailable');
  const requestImage = () => {
    session.imageRequired = true;
    try {
      if (!imageChallenge()) win.kcap_open?.(no);
      win.kcaptcha_init?.(no);
    } catch { return fail('image-unavailable'); }
    const code = imageChallenge();
    if (!code) return fail('image-unavailable');
    code.value = '';
    code.focus();
    return fail('image-captcha');
  };
  // A per-document guard also survives background worker suspension/restart.
  if (frame.dataset.dcbpvWriting === '1') return fail('busy');
  frame.dataset.dcbpvWriting = '1';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  let wrote = false;
  let checking = false;
  let stage = 'preflight-read';
  const ajax = async (path, body, signal=controller.signal) => {
    const response = await win.fetch(path, { method: 'POST', credentials: 'include',
      cache: 'no-store', redirect: 'error', signal,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' }, body });
    if (!response.ok) throw { status: response.status };
    return response.text();
  };
  const read = async (signal, focusId=target?.id || '') => {
    const body = new URLSearchParams({ id, no, cmt_id: id, cmt_no: no,
      focus_cno: focusId, focus_pno: target?.parent || '', e_s_n_o: value('e_s_n_o'),
      comment_page: '1', sort: 'D', prevCnt: '0', _GALLTYPE_: expectedType,
      secret_article_key: value('secret_article_key') || '', clean: '', nptest: '' });
    const response = await ajax('/board/comment/', body.toString(), signal);
    let data;
    try { data = JSON.parse(response); }
    catch (_) { throw { readCode: 'invalid-response' }; }
    // The native comment client also accepts null for an empty comment list.
    if (data?.comments === null && (data.total_cnt === 0 || data.total_cnt === '0')) data.comments = [];
    if (!Array.isArray(data?.comments) || !Number.isFinite(Number(data.total_cnt))) throw { readCode: 'invalid-response' };
    return data;
  };
  try {
    const before = await read();
    if (!frame.isConnected || frame.dataset.dcbpvCancelled === '1') return fail('cancelled');
    if (!deleting && target && !before.comments.some(item => String(item.no) === target.id
      && String(Number(item.depth) > 0 ? item.c_no : item.no) === target.parent
      && item.del_yn !== 'Y')) return fail('target');
    stage = 'authentication';
    const auth = await session.authFields(`${deleting ? 'delete' : 'submit'}:${request.target || ''}`, deleting ? 'comment_delete_submit' : media ? 'insert_icon' : 'comment_submit');
    if (!auth) return fail('authentication');
    stage = 'prepare-write';
    if (!frame.isConnected || frame.dataset.dcbpvCancelled === '1') return fail('cancelled');
    if (deleting) {
      const row = before.comments.find(item => String(item.no) === request.target && item.del_yn !== 'Y');
      const guest = session.owned.has(request.target) && session.owned.get(request.target) != null;
      if (!row || (!session.owned.has(request.target) && !(value('member_division') === 'Y' && row.my_cmt === 'Y' && row.del_btn === 'Y'))) return fail('ownership');
      if (guest && !request.password) return fail('input');
      const token = win.get_cookie?.('ci_c');
      if (!token) return fail('authentication');
      const body = new URLSearchParams({ci_t:token,id,no,re_no:request.target,mode:'del',_GALLTYPE_:expectedType,c_k_v:'dzc',rc_key:String(win.dc_rc_key),'g-recaptcha-response':'',...auth});
      if (guest) {
        const form = doc.getElementById('_cmt_del_form_');
        const time = doc.querySelector('input[name="v_cur_t"]')?.value;
        if (!form || !time) return fail('unavailable');
        for (const [key,val] of new win.FormData(form)) body.append(key,String(val));
        body.set('v_cur_t',time); body.set('re_password',request.password);
      }
      wrote=true;
      const response=(await ajax('/board/comment/comment_delete_submit',body.toString())).trim().split('||');
      if(response[0]==='false') return fail(response[1]==='captcha'?'authentication':'delete-rejected',{captcha:response[1]==='captcha'?(response[2]==='v3'?'v3':'v2'):null});
      if(response[0]!=='true') return fail('uncertain');
      checking=true;
      try {
        const after=await read();
        return {ok:true,deletedId:request.target,comments:after.comments,total:Number(after.total_cnt)};
      } catch (_) {return {ok:true,deletedId:request.target,refreshFailed:true};}
    }
    const body = new URLSearchParams({ id, no, reply_no: target?.id || 'undefined', memo: request.memo,
      _GALLTYPE_: expectedType, c_gall_id: id, c_gall_no: no,
      t_vch2: String($(doc).data('t_vch2')), t_vch2_chk: String($(doc).data('t_vch2_chk')),
      service_code: doc.service_code, 'g-recaptcha-response': '', rc_key: String(win.dc_rc_key), headTail: '""', ...auth });
    if(imageCode) body.set('code',imageCode);
    if (target) body.set('c_no', target.parent);
    for (const field of ['cur_t', 'check_6', 'check_7', 'check_8', 'check_9', 'check_10', 'recommend', 'c_r_k_x_z']) {
      if (value(field) == null) return fail('unavailable');
      body.set(field, value(field));
    }
    if (hasName) body.set('name', request.name);
    if (hasPassword) body.set('password', request.password);
    if (doc.getElementById('use_gall_nick')) {
      body.set('use_gall_nick', useGallNickname ? 'Y' : 'N');
      body.set('gall_nick_name', value(`gall_nick_name_${suffix}`) || '');
    }
    if (hasChallenge) {
      stage = 'authentication';
      if (typeof win.ts_cmt_fields !== 'function') return fail('authentication');
      const nativeFields = win.ts_cmt_fields();
      if (typeof nativeFields !== 'string') return fail('authentication');
      const fields = new URLSearchParams(nativeFields.replace(/^&/, ''));
      for (const [key, val] of fields) {
        if (!['cf-turnstile-response', 'ts_state', 'ts_focus_ms', 'ts_token_ms', 'ts_test'].includes(key)) return fail('authentication');
        body.set(key, val);
      }
      stage = 'prepare-write';
    }
    let endpoint='/board/forms/comment_submit',sendBody=body;
    if(media){
      // Official dccon.js?v=261026 / txtcon.js?v=261020 (2026-10-28).
      sendBody=new URLSearchParams({id,no,ci_t:win.get_cookie?.('ci_c')||'',_GALLTYPE_:expectedType,'g-recaptcha-response':'',...auth});
      if(!sendBody.get('ci_t'))return fail('authentication');
      for(const key of ['name','password','code','check_6','check_7','check_8','gall_nick_name','use_gall_nick','cf-turnstile-response','ts_state','ts_focus_ms','ts_token_ms','ts_test'])if(body.has(key))sendBody.set(key,body.get(key));
      if(target){sendBody.set('c_no',target.parent);sendBody.set('reply_no',target.id);}
      if(useGallNickname&&!sendBody.get('name'))sendBody.set('name',body.get('gall_nick_name')||'');
      if(media.kind==='dccon'){
        endpoint='/dccon/insert_icon';
        for(const [key,val] of Object.entries({package_idx:media.packages.join(','),detail_idx:media.details.join(','),double_con_chk:media.double?'1':'',input_type:'comment',t_vch2:String($(doc).data('t_vch2')),t_vch2_chk:String($(doc).data('t_vch2_chk')),c_gall_id:id,c_gall_no:no}))sendBody.set(key,val);
        if(media.big)sendBody.set('bigdccon','1');
      }else{endpoint='/txtcon/insert';for(const [key,val] of Object.entries({txtcon_text:media.text,txtcon_bg:media.bg,txtcon_color:media.color}))sendBody.set(key,val);}
    }
    wrote = true;
    let response;
    try {
      response=(await ajax(endpoint,sendBody.toString())).trim();
    } catch(error) {
      // A lost reply can follow a committed write. Only the server's own
      // member flags can corroborate a text comment without its receipt.
      if(media||error?.status||controller.signal.aborted||!frame.isConnected
        ||value('member_division')!=='Y')throw error;
      response='';
    }
    if (response === 'code_fail') return requestImage();
    if(media&&['not_buy','expired','unuseable','not_exists','fail','form_error','fail1'].includes(response))return fail('rejected');
    if (response.split('||')[0].trim() === 'false') {
      const parts=response.split('||');
      if(parts[1]==='captcha') return fail('authentication',{captcha:parts[2]==='v3'?'v3':'v2'});
      if (/자동\s*입력|방지\s*코드|kcaptcha|code_fail/i.test(parts[1] || '') ||
          (imageField && /코드|captcha/i.test(parts[1] || ''))) return requestImage();
      if (/인증|captcha/i.test(parts[1] || '')) return fail('authentication');
      return fail('rejected');
    }
    // HTTP 200 / non-false text alone is not evidence of registration.
    checking = true;
    const previous = new Set(before.comments.map(item => String(item.no)));
    const plain = raw => {
      const parsed = new DOMParser().parseFromString(String(raw).replace(/<br\s*\/?\s*>/gi, '\n'), 'text/html');
      parsed.querySelectorAll('a[class*="mention"][class*="deco"]').forEach(node => node.remove());
      return parsed.body.textContent.replace(/\r\n/g, '\n').trim();
    };
    const matchesThread=item=>target ? String(item.c_no)===target.parent : String(item.depth)==='0';
    if(!media && /^[1-9]\d*$/.test(response)){
      if(previous.has(response))return fail('uncertain');
      const verifyReceipt=async signal=>{
        if(!frame.isConnected||frame.dataset.dcbpvCancelled==='1')return fail('cancelled');
        try{
          const after=await read(signal,response);
          const rows=after.comments.filter(item=>String(item.no)===response);
          if(!rows.length)return fail('receipt-pending');
          if(rows.length!==1||!matchesThread(rows[0])||rows[0].del_yn==='Y'
            ||plain(rows[0].memo)!==request.memo.replace(/\r\n/g,'\n').trim())return fail('uncertain');
          return {ok:true,comments:after.comments,total:Number(after.total_cnt),addedId:response};
        }catch(error){return fail('receipt-pending',{status:Number(error?.status)||0,readFailed:true});}
      };
      session.verifyReceipt=verifyReceipt;
      let result=await verifyReceipt(controller.signal);
      for(const delay of [300,900]){
        if(result.code!=='receipt-pending'||result.readFailed||controller.signal.aborted)break;
        notify('auth',{message:'등록 응답을 받았습니다. 댓글 목록을 확인하는 중…'});
        await new Promise(resolve=>setTimeout(resolve,delay));
        result=await verifyReceipt(controller.signal);
      }
      return result;
    }
    const after = await read();
    const added = after.comments.filter(item => /^[1-9]\d*$/.test(String(item.no)) && !previous.has(String(item.no))
      && (media ? response==='ok' && (()=>{const parsed=new DOMParser().parseFromString(String(item.memo),'text/html');
        if(media.kind==='dccon'){
          const icons=[...parsed.querySelectorAll('.written_dccon')];
          // Live server markup omits detail IDs. Compare the selected native asset
          // as well, never merely the presence of an image or an HTTP 200.
          const assetKey=src=>{try{const url=new URL(src,win.location.href);return /^dcimg\d*\.dcinside\.com$/.test(url.hostname)&&url.pathname==='/dccon.php'?url.hostname+url.pathname+url.search:'';}catch(_){return '';}};
          return icons.length===media.details.length&&icons.every((node,i)=>node.getAttribute('detail')===media.details[i]||!!assetKey(media.assets[i])&&assetKey(node.getAttribute('src'))===assetKey(media.assets[i]));
        }
        const text=parsed.querySelector('.coment_dccon_txt .txtcon_txt,.comment_dccon_txt .txtcon_txt');return !!text&&plain(text.innerHTML)===media.text.replace(/\r\n/g,'\n').trim();})() : plain(item.memo) === request.memo.replace(/\r\n/g, '\n').trim())
      && matchesThread(item));
    if (added.length !== 1) return fail('uncertain');
    if(media){
      if(Number(after.total_cnt)<=Number(before.total_cnt))return fail('uncertain');
    }else if(value('member_division')!=='Y'||added[0].my_cmt!=='Y'||added[0].del_btn!=='Y'){
      return fail('uncertain');
    }
    return { ok: true, comments: after.comments, total: Number(after.total_cnt), addedId: String(added[0].no) };
  } catch (error) {
    const code = wrote ? 'uncertain' : stage === 'preflight-read' ? 'comment-read-failed'
      : stage === 'authentication' ? 'authentication' : 'network';
    return fail(code, { status: Number(error?.status || 0), refreshFailed:checking, stage,
      ...(stage === 'preflight-read' ? { readIssue: error?.readCode === 'invalid-response' ? 'invalid-response' : 'connection' } : {}) });
  } finally {
    clearTimeout(timer);
    delete frame.dataset.dcbpvWriting;
  }
}

async function handlePreviewCommentMessage(message, sender) {
  const article = previewCommentArticle(message.url);
  const source = previewCommentArticle(sender.url) || (() => {
    try { const url = new URL(sender.url); return url.origin === 'https://gall.dcinside.com' ? url : null; } catch (_) { return null; }
  })();
  if (!article || !source || sender.id !== chrome.runtime.id || sender.frameId !== 0
    || !Number.isInteger(sender.tab?.id) || !/^[a-f0-9-]{36}$/.test(message.key || '')
    || !['prepare','select','delete'].includes(message.operation)) return { ok: false, code: 'unavailable' };
  if ((message.draft != null && (typeof message.draft !== 'string' || message.draft.length > 10000))
    || !/^(?:[1-9]\d*)?$/.test(message.target || '')) return { ok: false, code: 'input' };
  const key = `${sender.tab.id}:${article.pathname}:${article.searchParams.get('id')}:${article.searchParams.get('no')}`;
  if (previewCommentBusy.has(key)) return { ok: false, code: 'busy' };
  previewCommentBusy.add(key);
  try {
    const results = await chrome.scripting.executeScript({ target: { tabId: sender.tab.id, frameIds: [0] },
      world: 'MAIN', func: previewCommentInPage,
      args: [{ operation: message.operation, url: article.href, key: message.key,
        draft: message.draft, target: message.target }] });
    return results[0]?.result || { ok: false, code: 'unavailable' };
  } catch (_) { return { ok: false, code: message.operation === 'submit' ? 'uncertain' : 'unavailable' }; }
  finally { previewCommentBusy.delete(key); }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== 'dcb.previewComment') return;
  handlePreviewCommentMessage(message, sender).then(respond, () => respond({ ok: false, code: 'unavailable' }));
  return true;
});
