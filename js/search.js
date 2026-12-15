// Client-side search using a pre-built JSON index
(function () {
  var overlay = document.getElementById('search-overlay');
  var input = document.getElementById('search-input');
  var resultsContainer = document.getElementById('search-results');
  var posts = [];
  var trigger = document.getElementById('search-open');
  if (!overlay || !overlay.showModal || !trigger) return;
  trigger.hidden = false;
  var more = document.querySelector('.nav-more');
  if (more) {
    document.addEventListener('click', function (event) {
      if (!more.contains(event.target)) more.open = false;
    });
    document.addEventListener('keydown', function (event) {
      if (more.open && event.key === 'Escape') {
        more.open = false;
        more.querySelector('summary').focus();
      }
    });
  }
  trigger.addEventListener('click', openSearch);
  document.getElementById('search-close').addEventListener('click', closeSearch);

  function openSearch() {
    if (more) more.open = false;
    overlay.showModal();
    input.value = '';
    input.focus();
    showMessage('Search titles and opening paragraphs.');
    if (posts.length === 0) loadIndex();
  }

  function closeSearch() {
    overlay.close();
  }

  function loadIndex() {
    fetch('/search.json')
      .then(function (r) {
        if (!r.ok) throw new Error('Search index unavailable');
        return r.json();
      })
      .then(function (data) {
        posts = Array.isArray(data) ? data : [];
        if (input.value) search(input.value);
      })
      .catch(function () {
        showMessage('Could not load search index.');
      });
  }

  function showMessage(message) {
    var paragraph = document.createElement('p');
    paragraph.className = 'search-no-results';
    paragraph.textContent = message;
    resultsContainer.textContent = '';
    resultsContainer.appendChild(paragraph);
  }

  function textValue(value) {
    return value == null ? '' : String(value);
  }

  function safeLocalUrl(value) {
    return typeof value === 'string' && value.charAt(0) === '/' && value.charAt(1) !== '/'
      ? value
      : '/';
  }

  function renderMatches(matches) {
    var fragment = document.createDocumentFragment();

    matches.forEach(function (post) {
      var link = document.createElement('a');
      var title = document.createElement('span');

      link.className = 'search-result';
      link.href = safeLocalUrl(post.url);
      title.className = 'search-result-title';
      title.textContent = textValue(post.title);
      link.appendChild(title);

      if (post.date) {
        var meta = document.createElement('span');
        meta.className = 'search-result-date';
        meta.textContent = textValue(post.date);
        link.appendChild(meta);
      }

      fragment.appendChild(link);
    });

    resultsContainer.textContent = '';
    resultsContainer.appendChild(fragment);
  }

  function search(query) {
    if (!query.trim()) { showMessage('Search titles and opening paragraphs.'); return; }
    var terms = query.trim().toLowerCase().split(/\s+/);
    var matches = posts.filter(function (post) {
      var haystack = [post.title, post.former_title, post.excerpt]
        .map(textValue)
        .join(' ')
        .toLowerCase();
      return terms.every(function (t) { return haystack.indexOf(t) !== -1; });
    }).slice(0, 10);

    if (matches.length === 0) {
      showMessage('No results found.');
      return;
    }
    renderMatches(matches);
  }

  // Keyboard shortcuts
  document.addEventListener('keydown', function (e) {
    // Cmd+K or Ctrl+K to open
    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
      e.preventDefault();
      overlay.open ? closeSearch() : openSearch();
    }
  });

  // Click outside to close
  overlay.addEventListener('click', function (e) {
    if (e.target === overlay) closeSearch();
  });

  if (input) {
    input.addEventListener('input', function () { search(this.value); });
  }
})();
