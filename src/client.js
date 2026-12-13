window.__ModuleLoader__.load({
  id: 'dsh-kairosoft-theme',
  factory() {
    const id = 'dsh-kairosoft-theme';
    const tokens = __ROOM_TOKENS__;
    const styles = __ROOM_STYLES__;
    const art = __ROOM_ART__;
    const contentSelector = '[data-conversation-content]:not([data-conversation-variant="embedded"])';
    const landmarks = [
      '[data-shell-overlay]', '[data-rightbar-col]', '[class*="_sidebarCol"]',
      '[data-chat-flow]', '[data-composer-card]', '[data-conversation-scroll]', contentSelector,
    ].join(',');

    function imageAsset(name) {
      const image = document.createElement('img');
      image.className = 'kr-' + name;
      image.alt = '';
      image.draggable = false;
      image.decoding = 'async';
      image.src = art[name];
      return image;
    }

    function createScene() {
      const scene = document.createElement('div');
      scene.setAttribute('data-kairosoft-scene', '');
      scene.setAttribute('aria-hidden', 'true');
      function backdrop(name) {
        const layer = document.createElement('div');
        layer.className = 'kr-' + name;
        layer.style.backgroundImage = 'url("' + art[name] + '")';
        scene.append(layer);
        return imageAsset(name).decode();
      }
      const day = backdrop('day');
      const night = backdrop('night');
      const veil = document.createElement('div');
      veil.className = 'kr-veil';
      scene.append(veil);
      function character(name) {
        const mover = document.createElement('div');
        mover.className = 'kr-mover';
        mover.dataset.actor = name;
        scene.append(mover);
        mover.append(imageAsset(name));
        return mover;
      }
      // Decode both before revealing the room. Later switches are opacity-only.
      Promise.allSettled([day, night]).then(() => {
        scene.dataset.ready = '';
      });
      return { scene, veil, pink: character('pink'), yellow: character('yellow') };
    }

    function visibleRect(element) {
      const rect = element?.getBoundingClientRect();
      return rect?.width > 0 && rect.height > 0 ? rect : null;
    }

    function setSpan(element, left, width) {
      element.style.left = left + 'px';
      element.style.width = width + 'px';
    }

    // Width and height describe the visible alpha bounds, not the padded file.
    // Give up the outer margin first, then scale the figure, then hide it.
    function positionActor(element, start, end, height, isLeft) {
      const space = end - start;
      const ratio = isLeft ? 864 / 1303 : 724 / 1214;
      const target = height * (isLeft ? 0.43 : 0.455) * ratio;
      const gap = Math.min(96, Math.max(48, space * 0.16), space * 0.23);
      const outer = Math.min(24, space * 0.08);
      const width = Math.min(target, space - gap - outer);
      element.hidden = width < 64 || height < 330;
      if (element.hidden) return;
      const offset = Math.max(outer, Math.min((space - width) / 2, space - width - gap));
      setSpan(element, isLeft ? start + offset : end - offset - width, width);
    }

    function mountRoom() {
      const style = document.createElement('style');
      style.dataset.kairosoftRoom = '';
      style.textContent = styles;
      const { scene, veil, pink, yellow } = createScene();
      let frame, content, sidebar, rightbar, flow, card;
      let lastGeometry;
      let pending = 0;
      let disposed = false;

      function layout() {
        const bounds = visibleRect(frame);
        const viewport = visibleRect(content);
        const messages = visibleRect(flow);
        const input = visibleRect(card);
        const columns = [messages, input].filter(Boolean);
        if (!bounds || !viewport || !columns.length || frame.hasAttribute('data-rightbar-fullscreen')) {
          scene.dataset.view = 'panel';
          return;
        }

        const rail = visibleRect(sidebar);
        const panel = visibleRect(rightbar);
        const start = Math.max(bounds.left, viewport.left, rail?.right ?? bounds.left);
        const end = Math.min(bounds.right, viewport.right, panel?.left ?? bounds.right);
        const left = Math.max(start, Math.min(...columns.map(rect => rect.left)));
        const right = Math.min(end, Math.max(...columns.map(rect => rect.right)));
        if (left >= right) {
          scene.dataset.view = 'panel';
          return;
        }
        if (scene.dataset.view !== 'room') scene.dataset.view = 'room';
        // Streaming often changes only the transcript height.
        const geometry = [bounds.left, bounds.width, bounds.height, start, end, left, right];
        if (lastGeometry && geometry.every((value, index) => value === lastGeometry[index])) return;
        lastGeometry = geometry;
        const readingLeft = left - bounds.left;
        const readingRight = right - bounds.left;
        // The lamp is 15.4% across the artwork. Shift it out from under the
        // rail, limiting the pan so the window stays visible on the right.
        const railWidth = Math.max(0, (rail?.right ?? bounds.left) - bounds.left);
        const pan = Math.min(railWidth * 0.42, bounds.width * 0.083,
          Math.max(0, railWidth + 55 - bounds.width * 0.154));
        scene.style.setProperty('--kr-pan', pan + 'px');
        const glowMargin = Math.min(bounds.width * 0.14, 290);
        setSpan(veil, readingLeft - glowMargin, right - left + glowMargin * 2);
        positionActor(pink, start - bounds.left, readingLeft, bounds.height, true);
        positionActor(yellow, readingRight, end - bounds.left, bounds.height, false);
      }

      const resize = new ResizeObserver(layout);
      function bind() {
        pending = 0;
        if (disposed) return;
        resize.disconnect();
        frame = document.querySelector('#root [data-shell-overlay]')?.parentElement;
        if (!frame) {
          scene.remove();
          return;
        }
        if (scene.parentElement !== frame) frame.prepend(scene);
        sidebar = frame.querySelector(':scope > [class*="_sidebarCol"]');
        rightbar = frame.querySelector(':scope > [data-rightbar-col]');
        const conversations = Array.from(frame.querySelectorAll(contentSelector));
        content = conversations.find(visibleRect) ?? conversations[0];
        flow = content?.querySelector('[data-chat-flow]');
        card = content?.querySelector('[data-composer-card]');
        const scroll = content?.querySelector('[data-conversation-scroll]');
        for (const node of [frame, sidebar, rightbar, content, scroll, flow, card]) {
          if (node) resize.observe(node);
        }
        layout();
      }

      // Streaming text and syntax spans should not cause repeated layout queries.
      function affectsLayout(record) {
        if (record.type === 'attributes') return true;
        for (const node of [...record.addedNodes, ...record.removedNodes]) {
          if (node === scene || node.nodeType !== 1) continue;
          if (node.matches(landmarks) || node.querySelector(landmarks)) return true;
        }
        return false;
      }
      const changes = new MutationObserver(records => {
        if (!pending && records.some(affectsLayout)) pending = requestAnimationFrame(bind);
      });

      function dispose() {
        if (disposed) return;
        disposed = true;
        changes.disconnect();
        resize.disconnect();
        cancelAnimationFrame(pending);
        style.removeEventListener('kr-unmount', dispose);
        style.remove();
        scene.remove();
      }

      // During a hot replacement the new factory can run before the old disposer.
      document.querySelector('style[data-kairosoft-room]')?.dispatchEvent(new Event('kr-unmount'));
      style.addEventListener('kr-unmount', dispose, { once: true });
      document.head.append(style);
      try {
        changes.observe(document.body, {
          childList: true, subtree: true, attributes: true,
          attributeFilter: ['data-content-phase', 'data-sidebar-collapsed', 'data-sidebar-drawer',
            'data-rightbar-fullscreen', 'data-rightbar-collapsed', 'data-global-panel', 'data-conversation-session'],
        });
        bind();
      } catch (error) {
        dispose();
        throw error;
      }
      return dispose;
    }

    return {
      inject: ['theme'],
      apply(ctx) {
        ctx.effect(() => ctx.theme.overrideTokens(id, tokens), 'cottage: theme tokens');
        ctx.effect(mountRoom, 'cottage: room and layout');
      },
    };
  },
});
