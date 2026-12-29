'use strict';

window.createChurchCalendar = function createChurchCalendar({ state, canEdit, save, cloud }) {
  const element = id => document.getElementById(id);
  const form = element('calendarForm');
  const dialog = element('calendarDialog');
  const taskFields = element('calendarTaskFields');
  const list = element('calendarList');
  const field = name => form.elements.namedItem(name);

  const timeZone = 'Asia/Taipei';
  const dayFormat = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
  });
  const dateTimeFormat = new Intl.DateTimeFormat('zh-TW', {
    timeZone, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
  const statuses = ['待處理', '進行中', '已完成'];
  const text = value => String(value ?? '');
  const escape = value => text(value).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
  const tasksFor = item => Object.values(item.tasks ?? {});
  const events = () => state().calendarEvents;
  const newID = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16)).join('-');
  const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value))
    && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
  const taiwanTime = (date, time) => Date.parse(date + 'T' + time + ':00+08:00');
  const nextDate = date => new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10);
  const overlaps = (item, date) => item.date <= date && item.endDate >= date;

  function today() {
    const parts = Object.fromEntries(dayFormat.formatToParts().map(part => [part.type, part.value]));
    return parts.year + '-' + parts.month + '-' + parts.day;
  }

  function formatDate(date) {
    return Number(date.slice(5, 7)) + '/' + Number(date.slice(8, 10))
      + '（' + weekdays[new Date(date + 'T00:00:00Z').getUTCDay()] + '）';
  }

  function sortedEvents() {
    return Object.values(events()).sort((a, b) => a.date.localeCompare(b.date)
      || a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title, 'zh-TW'));
  }

  function endTime(item) {
    return item.allDay
      ? taiwanTime(nextDate(item.endDate), '00:00')
      : taiwanTime(item.endDate, item.endTime || item.startTime);
  }

  function reminderTime(item) {
    return taiwanTime(item.date, item.allDay ? '09:00' : item.startTime) - item.reminder * 60000;
  }

  let month = today().slice(0, 7);
  let view = 'agenda';
  let upcoming = true;
  let selectedDate = '';
  let editingID = '';
  let reminderMarkup = '';

  function updateCloudStatus() {
    const { enabled, dirty, status } = cloud();
    element('calendarSync').hidden = !enabled || !canEdit();
    element('calendarSyncSave').disabled = !dirty;
    element('calendarSyncStatus').textContent = status;
  }

  function renderReminders(items = canEdit() ? sortedEvents() : []) {
    const now = Date.now();
    const currentDate = today();
    const reminderItems = [];
    for (const item of items) {
      const messages = [];
      if (item.reminder !== null && now >= reminderTime(item) && now <= endTime(item)) {
        messages.push('行程提醒 · ' + formatDate(item.date) + (item.allDay ? ' 全天' : ' ' + item.startTime));
      }
      const overdue = tasksFor(item).filter(task => task.due && task.due < currentDate && task.status !== '已完成').length;
      const dueToday = tasksFor(item).filter(task => task.due === currentDate && task.status !== '已完成').length;
      if (dueToday) messages.push(dueToday + ' 項今天到期');
      if (overdue) messages.push(overdue + ' 項逾期');
      if (messages.length) {
        reminderItems.push('<button type="button" data-cal-jump="' + escape(item.id) + '">'
          + escape(item.title + '｜' + messages.join('、')) + '</button>');
      }
    }
    const count = reminderItems.length;
    element('calendarReminders').hidden = count === 0;
    const markup = reminderItems.join('');
    if (markup !== reminderMarkup) {
      element('calendarReminderItems').innerHTML = markup;
      reminderMarkup = markup;
    }
    element('calendarReminderCount').hidden = count === 0;
    element('calendarReminderCount').textContent = String(count);
  }

  function renderMonth(items) {
    const grid = element('calendarGrid');
    grid.hidden = view !== 'month';
    if (grid.hidden) return;

    const first = new Date(month + '-01T00:00:00Z');
    const firstWeekday = first.getUTCDay();
    const last = new Date(first);
    last.setUTCMonth(last.getUTCMonth() + 1, 0);
    const currentDate = today();
    const cells = weekdays.map(day => '<div class="calendar-weekday">' + day + '</div>');
    cells.push(...Array(firstWeekday).fill('<div aria-hidden="true"></div>'));
    for (let day = 1; day <= last.getUTCDate(); day++) {
      const date = month + '-' + String(day).padStart(2, '0');
      const matching = items.filter(item => overlaps(item, date));
      const label = formatDate(date) + (matching.length ? '，' + matching.length + ' 個行程' : '，沒有行程');
      cells.push(`<button type="button" class="calendar-day" data-cal-day="${date}"
        aria-label="${label}" aria-pressed="${date === selectedDate}"${date === currentDate ? ' aria-current="date"' : ''}>
        <span class="calendar-day-number">${day}</span>
        ${matching.length ? '<span class="calendar-day-preview">' + escape(matching[0].title) + '</span>'
          + '<span class="calendar-day-count">' + matching.length + ' 筆</span>' : ''}</button>`);
    }
    grid.innerHTML = '<div class="calendar-grid">' + cells.join('') + '</div>';
  }

  function taskMarkup(task, eventID) {
    const due = task.due ? '期限 ' + task.due : '';
    const late = task.due && task.due < today() && task.status !== '已完成';
    const metadata = [task.owner && '負責 ' + task.owner, due, late && '逾期'].filter(Boolean).join(' · ');
    return `<li><div class="calendar-event-task"><div>${escape(task.title)}
      ${metadata ? `<small class="${late ? 'calendar-overdue' : 'muted'}">${escape(metadata)}</small>` : ''}</div>
      <select class="input" aria-label="${escape(task.title)}進度" data-cal-event="${escape(eventID)}" data-cal-status="${escape(task.id)}">
        ${statusOptions(task.status)}</select></div></li>`;
  }

  function statusOptions(current) {
    return statuses.map(status => `<option${status === current ? ' selected' : ''}>${status}</option>`).join('');
  }

  function eventMarkup(item, open) {
    const multiDay = item.endDate !== item.date;
    const timeLabel = item.allDay ? '全天' : item.startTime + (item.endTime && !multiDay ? '–' + item.endTime : '');
    const unfinished = tasksFor(item).filter(task => task.status !== '已完成').length;
    const reminder = item.reminder === null ? '' : dateTimeFormat.format(reminderTime(item));
    return `<details class="calendar-event" data-cal-item="${escape(item.id)}"${open.has(item.id) ? ' open' : ''}>
      <summary><span class="muted">${escape(timeLabel)}</span><span class="calendar-event-title">${escape(item.title)}</span>
      ${unfinished ? '<small class="muted">' + unfinished + ' 項待追蹤</small>' : ''}</summary>
      <div class="calendar-event-body">
        ${multiDay ? '<p>日期：' + escape(item.date + ' 至 ' + item.endDate + (item.endTime ? ' ' + item.endTime : '')) + '</p>' : ''}
        ${item.place ? '<p>地點：' + escape(item.place) + '</p>' : ''}
        ${item.owner ? '<p>負責同工：' + escape(item.owner) + '</p>' : ''}
        ${reminder ? '<p>提醒：' + escape(reminder) + '</p>' : ''}
        ${item.notes ? '<p class="calendar-event-notes">備註：' + escape(item.notes) + '</p>' : ''}
        ${tasksFor(item).length ? '<b>管制事項</b><ul>' + tasksFor(item).map(task => taskMarkup(task, item.id)).join('') + '</ul>' : ''}
        <div class="row"><button class="btn sm" type="button" data-cal-edit="${escape(item.id)}">編輯行程</button>
        <button class="btn sm" type="button" data-cal-download="${escape(item.id)}">下載行事曆檔（.ics）</button></div>
      </div></details>`;
  }

  function renderList(items) {
    const expanded = new Set([...list.querySelectorAll('details[open]')].map(node => node.dataset.calItem));
    const currentDate = today();
    let title;
    let filtered;
    if (selectedDate) {
      title = formatDate(selectedDate) + ' 行程';
      filtered = items.filter(item => overlaps(item, selectedDate));
    } else if (upcoming) {
      title = '近期行程';
      filtered = items.filter(item => item.endDate >= currentDate);
    } else {
      title = Number(month.slice(5)) + ' 月行程';
      filtered = items.filter(item => item.date.slice(0, 7) <= month && item.endDate.slice(0, 7) >= month);
    }

    element('calendarShowMonth').hidden = !selectedDate;
    element('calendarListTitle').textContent = title;
    if (!filtered.length) {
      list.innerHTML = '<p class="muted">這段期間尚無行程。</p>';
      return;
    }
    const groups = new Map();
    for (const item of filtered) {
      const date = selectedDate || item.date;
      if (!groups.has(date)) groups.set(date, []);
      groups.get(date).push(item);
    }
    list.innerHTML = [...groups].map(([date, group]) => '<div class="calendar-agenda-group">'
      + (selectedDate ? '' : '<h4>' + escape(date.slice(0, 4) + ' 年 ' + formatDate(date)) + '</h4>')
      + group.map(item => eventMarkup(item, expanded)).join('') + '</div>').join('');
  }

  function render() {
    updateCloudStatus();
    element('calendarNew').hidden = !canEdit();
    if (!canEdit()) {
      element('calendarGrid').replaceChildren();
      list.replaceChildren();
      renderReminders([]);
      return;
    }
    const items = sortedEvents();
    element('calendarMonthPicker').value = month;
    for (const [id, mode] of [['calendarAgenda', 'agenda'], ['calendarMonth', 'month']]) {
      const button = element(id);
      button.classList.toggle('active', view === mode);
      button.setAttribute('aria-pressed', String(view === mode));
    }
    renderMonth(items);
    renderList(items);
    renderReminders(items);
  }

  function setMonth(next) {
    month = next;
    upcoming = false;
    selectedDate = '';
    render();
  }

  function moveMonth(offset) {
    const date = new Date(month + '-01T00:00:00Z');
    date.setUTCMonth(date.getUTCMonth() + offset);
    setMonth(date.toISOString().slice(0, 7));
  }

  function addTask(task = {}) {
    const row = document.createElement('div');
    row.className = 'calendar-task-fields';
    row.dataset.taskId = task.id || newID();
    row.innerHTML = `<label class="field">事項<input class="input" data-cal-field="title" maxlength="160" required value="${escape(task.title)}"></label>
      <div class="calendar-form-grid">
        <label class="field">負責同工<input class="input" data-cal-field="owner" maxlength="80" value="${escape(task.owner)}"></label>
        <label class="field">期限<input class="input" type="date" data-cal-field="due" value="${escape(task.due)}"></label>
        <label class="field">進度<select class="input" data-cal-field="status">${statusOptions(task.status)}</select></label>
      </div>
      <button class="btn sm calendar-danger" type="button" data-cal-remove-task>移除事項</button>`;
    taskFields.appendChild(row);
    return row;
  }

  function toggleTimes() {
    field('startTime').disabled = field('endTime').disabled = field('allDay').checked;
    field('startTime').required = !field('allDay').checked;
  }

  function error(message) {
    element('calendarFormError').textContent = message;
    element('calendarFormError').hidden = !message;
  }

  function edit(item) {
    if (!canEdit()) return;
    editingID = item?.id || '';
    form.reset();
    error('');
    taskFields.replaceChildren();
    field('date').value = item?.date || selectedDate || (month === today().slice(0, 7) ? today() : month + '-01');
    field('endDate').value = item && item.endDate !== item.date ? item.endDate : '';
    for (const name of ['title', 'place', 'owner', 'startTime', 'endTime', 'notes', 'reminder']) {
      field(name).value = item?.[name] ?? '';
    }
    field('allDay').checked = item?.allDay ?? true;
    toggleTimes();
    if (item) tasksFor(item).forEach(addTask);
    element('calendarDialogTitle').textContent = item ? '編輯行程' : '新增行程';
    element('calendarDelete').hidden = !item;
    dialog.showModal();
    field('title').focus();
  }

  function showEvent(item) {
    const findCard = () => [...list.querySelectorAll('details')].find(node => node.dataset.calItem === item.id);
    render();
    let card = findCard();
    if (!card) {
      selectedDate = item.date;
      month = item.date.slice(0, 7);
      upcoming = false;
      render();
      card = findCard();
    }
    if (card) {
      card.open = true;
      const summary = card.querySelector('summary');
      summary.focus({ preventScroll: true });
      summary.scrollIntoView({ block: 'nearest' });
    }
  }

  function download(item) {
    const icsText = value => text(value).replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n')
      .replace(/;/g, '\\;').replace(/,/g, '\\,');
    const icsStamp = value => new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Fude Church//Church Calendar//ZH',
      'BEGIN:VEVENT', 'UID:' + item.id + '@fude-church-workbench', 'DTSTAMP:' + icsStamp(Date.now()),
      'SUMMARY:' + icsText(item.title)];
    if (item.allDay) {
      lines.push('DTSTART;VALUE=DATE:' + item.date.replaceAll('-', ''),
        'DTEND;VALUE=DATE:' + nextDate(item.endDate).replaceAll('-', ''));
    } else {
      lines.push('DTSTART:' + icsStamp(taiwanTime(item.date, item.startTime)));
      if (item.endTime) lines.push('DTEND:' + icsStamp(endTime(item)));
    }
    if (item.place) lines.push('LOCATION:' + icsText(item.place));
    if (item.reminder !== null) {
      const trigger = item.allDay
        ? 'TRIGGER;VALUE=DATE-TIME:' + icsStamp(reminderTime(item))
        : 'TRIGGER:-PT' + item.reminder + 'M';
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', trigger,
        'DESCRIPTION:' + icsText(item.title), 'END:VALARM');
    }
    lines.push('END:VEVENT', 'END:VCALENDAR');

    const encoder = new TextEncoder();
    function fold(line) {
      let result = '';
      let bytes = 0;
      for (const character of line) {
        const size = encoder.encode(character).length;
        if (bytes + size > 75) {
          result += '\r\n ';
          bytes = 1;
        }
        result += character;
        bytes += size;
      }
      return result;
    }
    const file = new Blob([lines.map(fold).join('\r\n') + '\r\n'], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = '福德行程_' + item.date + '.ics';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  form.addEventListener('submit', submit => {
    submit.preventDefault();
    if (!canEdit()) return;
    const title = field('title').value.trim();
    const date = field('date').value;
    const endDate = field('endDate').value || date;
    const allDay = field('allDay').checked;
    const startTime = allDay ? '' : field('startTime').value;
    const endInput = field('endTime').value;
    const end = allDay ? '' : endInput || (endDate !== date ? startTime : '');
    if (!title) return error('請輸入行程名稱。');
    if (!validDate(date) || !validDate(endDate) || endDate < date) return error('請確認日期。結束日期須等於或晚於開始日期。');
    if (!allDay && (!startTime || (endDate === date && end && end <= startTime))) {
      return error('請填寫開始時間。當天的結束時間須晚於開始時間。');
    }
    const tasks = {};
    for (const row of taskFields.children) {
      const value = name => row.querySelector('[data-cal-field="' + name + '"]').value.trim();
      const name = value('title');
      if (!name) return error('請輸入管制事項名稱，或移除空白事項。');
      const id = row.dataset.taskId;
      tasks[id] = { id, title: name, owner: value('owner'), due: value('due'), status: value('status') };
    }

    const id = editingID || newID();
    const item = { id, title, date, endDate, allDay, startTime, endTime: end,
      place: field('place').value.trim(), owner: field('owner').value.trim(),
      notes: field('notes').value.trim(), reminder: field('reminder').value ? Number(field('reminder').value) : null, tasks };
    events()[id] = item;
    save();
    dialog.close();
    showEvent(item);
  });

  element('calendarNew').onclick = () => edit();
  element('calendarCancel').onclick = () => dialog.close();
  element('calendarDelete').onclick = () => {
    if (!canEdit() || !events()[editingID] || !confirm('刪除這筆行程及其管制事項？')) return;
    delete events()[editingID];
    save();
    dialog.close();
    render();
  };
  element('calendarAddTask').onclick = () => addTask().querySelector('input').focus();
  taskFields.onclick = event => event.target.closest('[data-cal-remove-task]')?.closest('.calendar-task-fields')?.remove();
  field('allDay').onchange = toggleTimes;
  dialog.addEventListener('close', () => {
    if (!dialog.open) {
      editingID = '';
      form.reset();
      taskFields.replaceChildren();
      error('');
    }
  });

  element('calendarAgenda').onclick = () => {
    view = 'agenda';
    selectedDate = '';
    upcoming = month === today().slice(0, 7);
    render();
  };
  element('calendarMonth').onclick = () => {
    view = 'month';
    upcoming = false;
    render();
  };
  element('calendarPrev').onclick = () => moveMonth(-1);
  element('calendarNext').onclick = () => moveMonth(1);
  element('calendarToday').onclick = () => {
    month = today().slice(0, 7);
    selectedDate = '';
    upcoming = view === 'agenda';
    render();
  };
  element('calendarMonthPicker').onchange = event => {
    const value = event.target.value;
    if (validDate(value + '-01')) setMonth(value);
    else event.target.value = month;
  };
  element('calendarShowMonth').onclick = () => setMonth(month);
  element('calendarGrid').onclick = event => {
    const day = event.target.closest('[data-cal-day]');
    if (!day) return;
    const date = day.dataset.calDay;
    selectedDate = selectedDate === date ? '' : date;
    render();
    element('calendarGrid').querySelector('[data-cal-day="' + date + '"]')?.focus();
  };
  element('calendarReminderItems').onclick = event => {
    const id = event.target.closest('[data-cal-jump]')?.dataset.calJump;
    if (id && canEdit() && events()[id]) showEvent(events()[id]);
  };
  list.onclick = event => {
    if (!canEdit()) return;
    const editID = event.target.closest('[data-cal-edit]')?.dataset.calEdit;
    const downloadID = event.target.closest('[data-cal-download]')?.dataset.calDownload;
    if (editID && events()[editID]) edit(events()[editID]);
    if (downloadID && events()[downloadID]) download(events()[downloadID]);
  };
  list.onchange = event => {
    const { calEvent, calStatus } = event.target.dataset;
    if (!calEvent || !canEdit() || !statuses.includes(event.target.value)) return;
    const task = events()[calEvent]?.tasks?.[calStatus];
    if (task) {
      task.status = event.target.value;
      save();
      render();
      [...list.querySelectorAll('[data-cal-status]')].find(node => node.dataset.calStatus === calStatus
        && node.dataset.calEvent === calEvent)?.focus({ preventScroll: true });
    }
  };
  element('calendarSyncSave').onclick = () => element('cloudSave').click();
  new MutationObserver(updateCloudStatus).observe(element('cloudStatus'), {
    childList: true, characterData: true, subtree: true
  });
  setInterval(() => { if (!document.hidden) renderReminders(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) renderReminders(); });

  return {
    render,
    openEvent(id) { if(canEdit()&&Object.hasOwn(events(),id))showEvent(events()[id]); },
    reset() {
      if (dialog.open) dialog.close();
      editingID = '';
      form.reset();
      taskFields.replaceChildren();
      month = today().slice(0, 7);
      view = 'agenda';
      upcoming = true;
      selectedDate = '';
      render();
    }
  };
};
