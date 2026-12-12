window.ChatModule = (() => {
  const colors = [
    '#ffbc77', '#86c9ff', '#c4a4ff', '#ff9acf', '#80e7c2', '#ffe184',
    '#9eaaff', '#ffa79b', '#81e5f7', '#d2ee91', '#e7a5ff', '#f4caba'
  ];
  // Source rectangles in the original 1448 × 1086 illustration.
  const cats = [
    ['Мейн-кун', 5, 6, 398, 411], ['Сиамская', 404, 69, 319, 327],
    ['Британская короткошёрстная', 728, 83, 337, 319], ['Персидская', 1065, 81, 383, 329],
    ['Сфинкс', 12, 411, 372, 331], ['Бенгальская', 391, 413, 334, 330],
    ['Чёрно-белый кот', 738, 410, 325, 333], ['Шотландская вислоухая', 1071, 450, 366, 291],
    ['Рэгдолл', 4, 744, 399, 342], ['Абиссинская', 395, 744, 337, 333],
    ['Японский бобтейл', 732, 759, 330, 321], ['Бомбейская', 1074, 753, 354, 324]
  ];

  function catIcon(index) {
    const [label, x, y, width, height] = cats[index];
    const icon = document.createElement('span');
    icon.className = 'chat-cat';
    icon.title = label;
    icon.setAttribute('aria-hidden', 'true');
    const scale = 36 / Math.max(width, height);
    icon.style.width = width * scale + 'px';
    icon.style.height = height * scale + 'px';
    icon.style.backgroundSize = 1448 * scale + 'px ' + 1086 * scale + 'px';
    icon.style.backgroundPosition = -x * scale + 'px ' + -y * scale + 'px';
    return icon;
  }

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text ?? '';
    return div.innerHTML;
  }

  function addText(container, message) {
    for (const part of message.split(/(https?:\/\/[^\s<>"]+)/gi)) {
      if (!/^https?:\/\//i.test(part)) {
        container.append(part);
        continue;
      }
      const link = document.createElement('a');
      link.href = part;
      link.textContent = part;
      link.target = '_blank';
      link.rel = 'noopener noreferrer nofollow';
      container.append(link);
    }
  }

  function scrollToBottom(log) {
    if (log) log.scrollTop = log.scrollHeight;
  }

  function append(log, row, own = false) {
    const follow = own || log.scrollHeight - log.clientHeight - log.scrollTop <= 24;
    log.append(row);
    if (follow) scrollToBottom(log);
  }

  function appendMessage(log, { username, message, time, isSelf = false, chatStyle = 0 }) {
    if (!log) return;
    const slot = Number.isSafeInteger(chatStyle) && chatStyle >= 0 ? chatStyle : 0;
    const row = document.createElement('div');
    row.className = 'chat-message chat-entry' + (isSelf ? ' self self-message' : '');
    const cycle = Math.floor(slot / cats.length);
    row.style.setProperty('--author', cycle < colors.length
      ? colors[(slot + cycle) % colors.length]
      : 'hsl(' + Math.round(slot * 137.508 % 360) + ' 84% 78%)');
    const header = document.createElement('div');
    header.className = 'chat-message-header';
    const name = document.createElement('strong');
    name.textContent = username;
    name.dir = 'auto';
    const stamp = document.createElement('span');
    stamp.className = 'chat-time';
    stamp.textContent = time || '';
    header.append(name, stamp);
    const body = document.createElement('div');
    body.className = 'chat-message-body';
    addText(body, String(message || ''));
    row.append(catIcon(slot % cats.length), header, body);
    append(log, row, isSelf);
  }

  function appendSystemMessage(log, text) {
    if (!log) return;
    const row = document.createElement('div');
    row.className = 'chat-message system-message';
    row.textContent = text;
    append(log, row);
  }

  function clearChat(log) {
    log?.replaceChildren();
  }

  return { appendMessage, appendSystemMessage, clearChat, escapeHtml, scrollToBottom };
})();
