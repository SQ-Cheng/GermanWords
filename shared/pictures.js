const WordPictures = (() => {
  const files = new Map();
  for (const [file, words] of WordPicturesData) {
    for (const name of words) files.set(name, file);
  }
  const image = document.getElementById('wordPicture');
  const button = document.getElementById('showPicture');
  const layout = button.parentElement;
  const viewer = document.createElement('dialog');
  viewer.id = 'pictureViewer';
  viewer.setAttribute('aria-label', '单词图片，点击关闭');
  const fullImage = new Image();
  viewer.append(fullImage);
  document.body.append(viewer);
  button.onclick = event => {
    event.stopPropagation();
    fullImage.src = image.src;
    viewer.showModal();
  };
  viewer.onclick = () => viewer.close();

  const toggle = document.getElementById('showPictures');
  const preference = 'german_show_pictures_v1';
  try { toggle.checked = localStorage.getItem(preference) !== 'false'; } catch (_) {}
  let file;
  function render() {
    button.hidden = !toggle.checked || !file;
    layout.classList.toggle('illustrated', !button.hidden);
    if (button.hidden) image.removeAttribute('src');
    else image.setAttribute('src', 'pictures/' + file);
  }
  image.onerror = () => {
    if (!image.complete || image.naturalWidth) return;
    file = undefined;
    render();
  };
  toggle.onchange = () => {
    render();
    try { localStorage.setItem(preference, String(toggle.checked)); } catch (_) {}
  };
  function fileFor(word) {
    const name = word && Vocabulary.wordKey(word.german);
    // Ambiguous headwords may have only qualified mappings, with no generic fallback.
    return word && (files.get(word.gender + ' ' + name) ||
      files.get(word.type + ' ' + name) || files.get(name));
  }
  function show(word) {
    const next = fileFor(word);
    if (file === next) return;
    file = next;
    render();
  }
  function credits() {
    return '实拍照片：Wikimedia Commons、Openverse。已缩放并转为 WebP，按各原图许可分发。\n' +
      '补充插图：OpenMoji 贡献者 · https://openmoji.org/ · CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/\n\n' +
      WordPicturesData.map(([file, words, source]) => words.join('、') + ' · ' + source).join('\n\n');
  }
  return {show, credits, fileFor};
})();