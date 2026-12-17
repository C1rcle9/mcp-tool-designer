(function (root) {
  var Model = root.McpModel;
  var Schema = root.McpSchema;
  var Storage = root.McpStorage;
  var IO = root.McpIO;
  if (!Model || !Schema || !Storage || !IO) throw new Error('脚本加载顺序不正确');
  if (typeof document === 'undefined') return;

  var store = Storage.createStore(localStorage);
  var draft = Model.createBlankDraft();
  var previewText = '';

  var els = {
    message: document.getElementById('message'),
    toolName: document.getElementById('tool-name'),
    toolDescription: document.getElementById('tool-description'),
    toolExtra: document.getElementById('tool-extra'),
    paramList: document.getElementById('param-list'),
    preview: document.getElementById('preview'),
    newBtn: document.getElementById('new-btn'),
    pasteBtn: document.getElementById('paste-btn'),
    fileInput: document.getElementById('file-input'),
    addParam: document.getElementById('add-param'),
    copyBtn: document.getElementById('copy-btn'),
    downloadBtn: document.getElementById('download-btn'),
    importDialog: document.getElementById('import-dialog'),
    importText: document.getElementById('import-text'),
    importError: document.getElementById('import-error'),
    importCancel: document.getElementById('import-cancel'),
    importConfirm: document.getElementById('import-confirm'),
  };

  function showMessage(text, kind) {
    var value = text || '';
    els.message.hidden = value === '';
    els.message.textContent = value;
    els.message.classList.toggle('ok', kind === 'ok');
    if (value) els.message.dataset.kind = kind || 'error';
    else delete els.message.dataset.kind;
  }

  function extraLabel(extra) {
    var keys = Object.keys(extra || {});
    if (!keys.length) return '';
    return '已保留未编辑字段：' + keys.join('、');
  }

  function saveDraft() {
    try {
      store.save(draft);
    } catch (e) {
      showMessage('本地草稿写入失败', 'error');
      return false;
    }
    if (els.message.dataset.kind === 'storage') showMessage('');
    return true;
  }

  function persist() {
    saveDraft();
    renderPreview();
  }

  function renderPreview() {
    try {
      previewText = Schema.toPrettyJson(draft);
      els.preview.textContent = previewText;
      els.copyBtn.disabled = false;
      els.downloadBtn.disabled = false;
    } catch (err) {
      previewText = '';
      els.preview.textContent = '';
      els.copyBtn.disabled = true;
      els.downloadBtn.disabled = true;
      showMessage(err.message || '无法生成 JSON', 'error');
    }
    return previewText;
  }

  function bindText(input, apply) {
    var composing = false;
    input.addEventListener('compositionstart', function () { composing = true; });
    input.addEventListener('compositionend', function () {
      composing = false;
      apply(input.value);
    });
    input.addEventListener('input', function () {
      if (!composing) apply(input.value);
    });
  }

  function render() {
    els.toolName.value = draft.name;
    els.toolDescription.value = draft.description;
    var toolNote = extraLabel(draft.extra);
    els.toolExtra.hidden = toolNote === '';
    els.toolExtra.textContent = toolNote;
    renderParams();
    renderPreview();
  }

  function renderParams() {
    els.paramList.replaceChildren();
    if (!draft.parameters.length) {
      var empty = document.createElement('p');
      empty.id = 'param-empty';
      empty.className = 'empty';
      empty.textContent = '还没有参数。对象和数组可以继续嵌套子字段。';
      els.paramList.appendChild(empty);
      return;
    }
    els.paramList.appendChild(renderLevel(draft.parameters));
  }

  function renderLevel(nodes) {
    var level = document.createElement('div');
    level.className = 'level';
    for (var i = 0; i < nodes.length; i += 1) level.appendChild(renderNode(nodes[i]));
    return level;
  }

  function renderNode(node) {
    var row = document.createElement('div');
    row.className = 'param';
    row.dataset.id = node.id;
    row.dataset.role = node.role;
    row.dataset.type = node.type;

    var grid = document.createElement('div');
    grid.className = 'param-grid';

    if (node.role === 'items') {
      var badge = document.createElement('span');
      badge.className = 'items-label';
      badge.textContent = 'items';
      badge.title = '数组元素';
      grid.appendChild(badge);
    } else {
      var name = document.createElement('input');
      name.className = 'param-name';
      name.type = 'text';
      name.value = node.name;
      name.placeholder = '参数名';
      name.setAttribute('aria-label', '参数名');
      name.autocomplete = 'off';
      name.spellcheck = false;
      bindName(name, node);
      grid.appendChild(name);
    }

    var type = document.createElement('select');
    type.className = 'param-type';
    type.setAttribute('aria-label', '参数类型');
    for (var i = 0; i < Model.TYPES.length; i += 1) {
      var option = document.createElement('option');
      option.value = Model.TYPES[i];
      option.textContent = Model.TYPES[i];
      type.appendChild(option);
    }
    type.value = node.type;
    type.addEventListener('change', function () {
      Model.setType(node, type.value);
      showMessage('');
      saveDraft();
      render();
    });
    grid.appendChild(type);

    var description = document.createElement('input');
    description.className = 'param-description';
    description.type = 'text';
    description.value = node.description;
    description.placeholder = '参数说明';
    description.setAttribute('aria-label', '参数说明');
    bindText(description, function (value) {
      node.description = value;
      persist();
    });
    grid.appendChild(description);

    if (node.role !== 'items') {
      var requiredLabel = document.createElement('label');
      requiredLabel.className = 'required';
      var required = document.createElement('input');
      required.className = 'param-required';
      required.type = 'checkbox';
      required.checked = node.required;
      required.addEventListener('change', function () {
        node.required = required.checked;
        persist();
      });
      requiredLabel.appendChild(required);
      requiredLabel.appendChild(document.createTextNode('必传'));
      grid.appendChild(requiredLabel);

      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'param-delete';
      remove.textContent = '删除';
      remove.addEventListener('click', function () {
        Model.removeParam(draft, node.id);
        showMessage('');
        saveDraft();
        render();
      });
      grid.appendChild(remove);
    }

    row.appendChild(grid);

    var note = extraLabel(node.extra);
    if (note) {
      var extra = document.createElement('p');
      extra.className = 'extra-note';
      extra.textContent = note;
      row.appendChild(extra);
    }

    if (node.type === 'object') {
      var actions = document.createElement('div');
      actions.className = 'nested-actions';
      var addChild = document.createElement('button');
      addChild.type = 'button';
      addChild.className = 'param-add-child';
      addChild.textContent = '添加子字段';
      addChild.addEventListener('click', function () {
        addProperty(node.id);
      });
      actions.appendChild(addChild);
      row.appendChild(actions);
    }

    if ((node.type === 'object' || node.type === 'array') && node.children.length) {
      row.appendChild(renderLevel(node.children));
    }
    return row;
  }

  function bindName(input, node) {
    var composing = false;
    var startName = node.name;
    input.addEventListener('focus', function () { startName = node.name; });
    function commit(revertIfInvalid) {
      var result = Model.renameParam(draft, node.id, input.value);
      if (!result.ok) {
        if (revertIfInvalid) {
          Model.renameParam(draft, node.id, startName);
          input.value = startName;
          persist();
        }
        showMessage('同一层参数名不能重复', 'duplicate');
        return;
      }
      if (els.message.dataset.kind === 'duplicate') showMessage('');
      persist();
    }
    input.addEventListener('compositionstart', function () { composing = true; });
    input.addEventListener('compositionend', function () {
      composing = false;
      commit(false);
    });
    input.addEventListener('input', function () {
      if (!composing) commit(false);
    });
    input.addEventListener('blur', function () { commit(true); });
  }

  function addProperty(parentId) {
    var node = Model.addProperty(draft, parentId);
    if (!node) return;
    showMessage('');
    saveDraft();
    render();
    var row = els.paramList.querySelector('[data-id="' + CSS.escape(node.id) + '"]');
    var field = row && row.querySelector('.param-name');
    if (field) field.focus();
  }

  function importText(text) {
    var result = Schema.applyImport(draft, text);
    if (!result.ok) {
      showMessage(result.error, 'import');
      els.importError.hidden = false;
      els.importError.textContent = result.error;
      return false;
    }
    draft = result.draft;
    els.importError.hidden = true;
    els.importError.textContent = '';
    showMessage('');
    saveDraft();
    render();
    return true;
  }

  els.toolName.addEventListener('input', function () {
    draft.name = els.toolName.value;
    persist();
  });
  els.toolDescription.addEventListener('input', function () {
    draft.description = els.toolDescription.value;
    persist();
  });
  els.newBtn.addEventListener('click', function () {
    draft = Model.createBlankDraft();
    showMessage('');
    saveDraft();
    render();
  });
  els.addParam.addEventListener('click', function () { addProperty(null); });
  els.pasteBtn.addEventListener('click', function () {
    els.importError.hidden = true;
    if (typeof els.importDialog.showModal === 'function') els.importDialog.showModal();
  });
  els.importCancel.addEventListener('click', function () { els.importDialog.close(); });
  els.importConfirm.addEventListener('click', function () {
    if (importText(els.importText.value)) {
      els.importText.value = '';
      els.importDialog.close();
    }
  });
  els.fileInput.addEventListener('change', function () {
    var file = els.fileInput.files && els.fileInput.files[0];
    els.fileInput.value = '';
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () { importText(String(reader.result || '')); };
    reader.onerror = function () { showMessage('文件读取失败，当前表单未改动', 'import'); };
    reader.readAsText(file, 'utf-8');
  });
  els.copyBtn.addEventListener('click', function () {
    var text = renderPreview();
    if (!text) return;
    IO.copyText(text).then(function (ok) {
      showMessage(ok ? '已复制到剪贴板' : '复制失败', ok ? 'ok' : 'error');
    });
  });
  els.downloadBtn.addEventListener('click', function () {
    var text = renderPreview();
    if (!text) return;
    try {
      IO.downloadText(text, IO.filenameForTool(draft.name));
      showMessage('已开始下载', 'ok');
    } catch (e) {
      showMessage('下载失败', 'error');
    }
  });

  var loaded;
  try {
    loaded = store.load();
  } catch (e) {
    loaded = { ok: false, draft: Model.createBlankDraft(), warning: '本地草稿无法恢复' };
  }
  draft = loaded.draft;
  if (!loaded.ok) showMessage(loaded.warning, 'storage');
  render();
})(typeof globalThis !== 'undefined' ? globalThis : this);
