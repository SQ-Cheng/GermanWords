// Shared form only. Device metadata and network access belong to the native hosts.
const Feedback = (() => {
  const dialog = document.createElement('dialog');
  dialog.id = 'feedbackDialog';
  dialog.setAttribute('aria-labelledby', 'feedbackTitle');
  dialog.innerHTML = '<form id="feedbackForm"><h2 id="feedbackTitle" tabindex="-1" autofocus>意见反馈</h2>' +
    '<fieldset id="wordIssues" hidden><legend>请选择问题（可多选）</legend>' +
    ['语音缺失','发音错误','发音异常','图片错误','图片不适合'].map(issue =>
      '<label><input type="checkbox" value="' + issue + '"> ' + issue + '</label>').join('') +
    '</fieldset><label id="feedbackPrompt" for="feedbackMessage">请描述遇到的问题或建议</label>' +
    '<textarea id="feedbackMessage" rows="6" maxlength="4000" required></textarea>' +
    '<p id="feedbackDescription">请勿填写密码等敏感信息。</p>' +
    '<p id="feedbackStatus" role="status"></p><div class="feedback-actions">' +
    '<button type="button" id="feedbackCancel">关闭</button><button id="feedbackSubmit" type="submit">提交</button></div></form>';
  document.body.appendChild(dialog);
  const uploadLink = document.getElementById('uploadWordReport');
  if (uploadLink) dialog.querySelector('form').appendChild(uploadLink);
  const description = document.getElementById('feedbackDescription');
  const message = document.getElementById('feedbackMessage');
  const status = document.getElementById('feedbackStatus');
  const issues = document.getElementById('wordIssues');
  const flag = document.getElementById('reportWord');
  const submit = document.getElementById('feedbackSubmit');
  let current;
  let draft;
  let busy = false;
  let send;
  function complete(success) {
    busy = false;
    submit.disabled = false;
    message.disabled = false;
    issues.disabled = false;
    if (success) {
      message.value = '';
      for (const option of issues.querySelectorAll('input')) option.checked = false;
    }
    status.textContent = success ? '反馈已提交，谢谢。' : '提交失败，内容已保留，请检查网络后重试。';
  }
  document.getElementById('feedbackCancel').onclick = () => dialog.close();
  document.getElementById('feedbackForm').onsubmit = async event => {
    event.preventDefault();
    let text = message.value.trim();
    if (draft) {
      const selected = Array.from(issues.querySelectorAll(':checked'), option => option.value);
      if (!selected.length) { status.textContent = '请选择至少一项问题。'; return; }
      text = [draft, '问题：' + selected.join('、'), text && '补充：' + text].filter(Boolean).join('\n');
    }
    if (busy) return;
    if (!text || text.length > 4000) { status.textContent = '请输入 1～4000 字的反馈。'; return; }
    if (!send) {
      const link = document.createElement('a');
      link.download = 'feedback-web-' + Date.now() + '.json';
      link.href = URL.createObjectURL(new Blob([JSON.stringify({schema:1, submittedAtUnixMs:Date.now(),
        message:text, app:{platform:'web',versionName:document.getElementById('appVersion').textContent.replace('·','').trim()}},null,2)],{type:'application/json'}));
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      status.textContent = '请点击下方入口，选择刚保存的 JSON 文件完成提交。';
      if (uploadLink) uploadLink.hidden = false;
      return;
    }
    busy = true;
    issues.disabled = true;
    submit.disabled = true;
    message.disabled = true;
    status.textContent = '正在提交…';
    try {
      await send(text);
      complete(true);
    } catch (_) { complete(false); }
  };
  return {
    setWord(word, pause, findAudio) {
      current = word;
      flag.hidden = !word;
      flag.onclick = event => {
        event.stopPropagation();
        if (!current || busy) return;
        pause();
        const audio = findAudio(current);
        const image = document.getElementById('wordPicture').getAttribute('src');
        const details = current.course ? [
          '词表：' + current.sourceBook,
          '指定录音：' + (current.pronounce || '未指定'),
          '匹配录音：' + (audio ? audio.course ? audio.name : '导入录音' : '未匹配')
        ] : ['导入词表', '匹配录音：' + (audio ? '有' : '无')];
        Feedback.open(['单词：' + current.german, ...details, '图片：' + (image || '未显示')].join('\n'));
      };
    },
    open(report = '') {
      if (!busy) {
        if (draft !== report) document.getElementById('feedbackForm').reset();
        draft = report;
        issues.hidden = !draft;
        description.textContent = draft
          ? '将附带当前单词、词表来源、录音匹配和配图信息。请勿填写敏感信息。'
          : '请勿填写密码等敏感信息。';
        message.required = !draft;
        message.maxLength = draft ? 1000 : 4000;
        document.getElementById('feedbackTitle').textContent = draft ? draft.split('\n')[0] : '意见反馈';
        document.getElementById('feedbackPrompt').textContent = draft ? '补充说明（选填）' : '请描述遇到的问题或建议';
        submit.textContent = send ? '提交' : '保存反馈文件';
        if (uploadLink) uploadLink.hidden = true;
        status.textContent = '';
      }
      dialog.showModal();
    },
    setSender(sender) { send = sender; },
    back() { if (!dialog.open) return false; dialog.close(); return true; }
  };
})();
