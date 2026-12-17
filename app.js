(function (global) {
  "use strict";

  function clearNode(node) {
    while (node && node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function isSafeHref(url) {
    if (typeof url !== "string") return false;
    var trimmed = url.trim();
    if (!trimmed) return false;
    var lower = trimmed.toLowerCase();
    return (
      lower.indexOf("https://") === 0 ||
      lower.indexOf("http://") === 0 ||
      lower.indexOf("./") === 0 ||
      lower.indexOf("../") === 0 ||
      lower.indexOf("#") === 0
    );
  }

  function renderBlock(block, doc, widgets, onImageClick) {
    if (!block || !doc) return null;

    var wrap = doc.createElement("section");
    wrap.className = "case-block case-block--" + (block.type || "unknown");

    if (block.heading) {
      var h4 = doc.createElement("h4");
      h4.className = "case-block-heading";
      h4.textContent = block.heading;
      wrap.appendChild(h4);
    }

    if (block.type === "paragraph") {
      var p = doc.createElement("p");
      p.className = "case-paragraph";
      p.textContent = block.text || "";
      wrap.appendChild(p);
      return wrap;
    }

    if (block.type === "bullets") {
      var ul = doc.createElement("ul");
      ul.className = "case-bullets";
      var items = Array.isArray(block.items) ? block.items : [];
      for (var i = 0; i < items.length; i += 1) {
        var li = doc.createElement("li");
        li.textContent = items[i];
        ul.appendChild(li);
      }
      wrap.appendChild(ul);
      return wrap;
    }

    if (block.type === "table") {
      var tableWrap = doc.createElement("div");
      tableWrap.className = "case-table-wrap";
      var table = doc.createElement("table");
      table.className = "case-table";

      var columns = Array.isArray(block.columns) ? block.columns : [];
      if (columns.length > 0) {
        var thead = doc.createElement("thead");
        var headRow = doc.createElement("tr");
        for (var c = 0; c < columns.length; c += 1) {
          var th = doc.createElement("th");
          th.textContent = columns[c];
          headRow.appendChild(th);
        }
        thead.appendChild(headRow);
        table.appendChild(thead);
      }

      var tbody = doc.createElement("tbody");
      var rows = Array.isArray(block.rows) ? block.rows : [];
      for (var r = 0; r < rows.length; r += 1) {
        var tr = doc.createElement("tr");
        var rowCells = Array.isArray(rows[r]) ? rows[r] : [];
        for (var k = 0; k < rowCells.length; k += 1) {
          var td = doc.createElement("td");
          td.textContent = rowCells[k];
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      tableWrap.appendChild(table);
      wrap.appendChild(tableWrap);
      return wrap;
    }

    if (block.type === "image") {
      var fig = doc.createElement("figure");
      fig.className = "case-figure";

      var imgBtn = doc.createElement("button");
      imgBtn.type = "button";
      imgBtn.className = "case-image-btn";
      imgBtn.setAttribute("aria-label", block.alt || "点击放大查看图片");

      var img = doc.createElement("img");
      img.className = "case-image";
      img.setAttribute("src", block.src || "");
      img.setAttribute("alt", block.alt || "");
      imgBtn.appendChild(img);

      if (typeof onImageClick === "function") {
        imgBtn.addEventListener("click", function () {
          onImageClick(block.src || "", block.alt || "", block.caption || "");
        });
      }
      fig.appendChild(imgBtn);

      if (block.caption) {
        var cap = doc.createElement("figcaption");
        cap.className = "case-figcaption";
        cap.textContent = block.caption;
        fig.appendChild(cap);
      }
      wrap.appendChild(fig);
      return wrap;
    }

    if (block.type === "timeline") {
      var list = doc.createElement("div");
      list.className = "case-timeline";
      var tItems = Array.isArray(block.items) ? block.items : [];
      for (var t = 0; t < tItems.length; t += 1) {
        var item = tItems[t];
        var rowEl = doc.createElement("div");
        rowEl.className = "case-timeline-item";
        var stage = doc.createElement("div");
        stage.className = "case-timeline-stage";
        stage.textContent = item.stage || "";
        var detail = doc.createElement("p");
        detail.className = "case-timeline-detail";
        detail.textContent = item.detail || "";
        rowEl.appendChild(stage);
        rowEl.appendChild(detail);
        list.appendChild(rowEl);
      }
      wrap.appendChild(list);
      return wrap;
    }

    if (block.type === "terminal") {
      var pre = doc.createElement("pre");
      pre.className = "case-terminal";
      pre.textContent = block.code || "";
      wrap.appendChild(pre);
      return wrap;
    }

    if (block.type === "links") {
      var linkList = doc.createElement("ul");
      linkList.className = "case-links";
      var lItems = Array.isArray(block.items) ? block.items : [];
      for (var l = 0; l < lItems.length; l += 1) {
        var lItem = lItems[l];
        var liEl = doc.createElement("li");
        liEl.className = "case-link-item";

        if (isSafeHref(lItem.url)) {
          var a = doc.createElement("a");
          a.setAttribute("href", lItem.url);
          a.setAttribute("target", "_blank");
          a.setAttribute("rel", "noopener noreferrer");
          a.textContent = lItem.label || lItem.url;
          liEl.appendChild(a);
        } else {
          var span = doc.createElement("span");
          span.textContent = lItem.label || "";
          liEl.appendChild(span);
        }

        if (lItem.note) {
          var noteSpan = doc.createElement("span");
          noteSpan.className = "case-link-note";
          noteSpan.textContent = " — " + lItem.note;
          liEl.appendChild(noteSpan);
        }
        linkList.appendChild(liEl);
      }
      wrap.appendChild(linkList);
      return wrap;
    }

    if (block.type === "widget") {
      var host = doc.createElement("div");
      host.className = "case-widget-host";
      var widgetDef = widgets && widgets[block.widget];
      if (widgetDef && typeof widgetDef.mount === "function") {
        widgetDef.mount(host, doc);
      } else {
        var fallback = doc.createElement("p");
        fallback.textContent = "交互组件未加载：" + (block.widget || "");
        host.appendChild(fallback);
      }
      wrap.appendChild(host);
      return wrap;
    }

    return wrap;
  }

  function filterProjects(projects, category) {
    if (!Array.isArray(projects)) return [];
    if (!category || category === "全部") {
      return projects.slice();
    }
    return projects.filter(function (p) {
      return p && p.category === category;
    });
  }

  function visibleSections(data) {
    var tl = data && data.timeline;
    var showTimeline = Boolean(tl && tl.enabled && Array.isArray(tl.items) && tl.items.length > 0);

    var ct = data && data.contact;
    var fields = [];
    if (ct && ct.openToWork) {
      if (typeof ct.realName === "string" && ct.realName.trim()) fields.push("realName");
      if (typeof ct.email === "string" && ct.email.trim()) fields.push("email");
      if (typeof ct.wechat === "string" && ct.wechat.trim()) fields.push("wechat");
    }

    return {
      timeline: showTimeline,
      contactDetails: fields.length > 0,
      fields: fields
    };
  }

  function initPortfolioApp(doc, data, widgets) {
    if (!doc || !data) return;

    if (data.meta && data.meta.title) {
      doc.title = data.meta.title;
    }

    // 主题切换（兼容 file:// 下 localStorage 受限的情况）
    var themeBtn = doc.getElementById("theme-toggle");
    var currentTheme = "light";
    try {
      var saved = global.localStorage && global.localStorage.getItem("portfolio-theme");
      if (saved === "dark" || saved === "light") currentTheme = saved;
    } catch (e) {
      currentTheme = "light";
    }

    function applyTheme(theme) {
      currentTheme = theme;
      doc.documentElement.setAttribute("data-theme", theme);
      if (themeBtn) {
        themeBtn.textContent = theme === "dark" ? "浅色模式" : "深色模式";
      }
      try {
        if (global.localStorage) {
          global.localStorage.setItem("portfolio-theme", theme);
        }
      } catch (e) {
        // 忽略受限存储环境错误
      }
    }
    applyTheme(currentTheme);

    if (themeBtn) {
      themeBtn.addEventListener("click", function () {
        applyTheme(currentTheme === "dark" ? "light" : "dark");
      });
    }

    // Hero 区域渲染与岗位方向一键切换
    var hero = data.hero || {};
    var navHandle = doc.getElementById("nav-handle");
    var heroBadge = doc.getElementById("hero-badge");
    var heroTitle = doc.getElementById("hero-title");
    var heroRolesEl = doc.getElementById("hero-roles");
    var heroTagline = doc.getElementById("hero-tagline");
    var heroFocus = doc.getElementById("hero-focus");
    var heroPillarsEl = doc.getElementById("hero-pillars");
    var heroGithubLink = doc.getElementById("hero-github-link");

    if (navHandle) navHandle.textContent = hero.handle || "lin060924";
    if (heroBadge) heroBadge.textContent = hero.badge || "";
    if (heroTitle) heroTitle.textContent = hero.title || "";
    if (heroGithubLink && data.contact && isSafeHref(data.contact.github)) {
      heroGithubLink.setAttribute("href", data.contact.github);
    }

    var roles = Array.isArray(hero.roles) ? hero.roles : [];
    var activeRoleIdx = 0;

    function syncRoleUI() {
      if (!roles.length) return;
      var activeRole = roles[activeRoleIdx] || roles[0];
      if (heroTagline) heroTagline.textContent = activeRole.tagline || "";
      if (heroFocus) heroFocus.textContent = activeRole.focus || "";
      if (heroRolesEl) {
        var btns = heroRolesEl.querySelectorAll("button");
        for (var i = 0; i < btns.length; i += 1) {
          btns[i].className = i === activeRoleIdx ? "role-pill is-active" : "role-pill";
          btns[i].setAttribute("aria-pressed", i === activeRoleIdx ? "true" : "false");
        }
      }
    }

    if (heroRolesEl && roles.length) {
      clearNode(heroRolesEl);
      for (var r = 0; r < roles.length; r += 1) {
        (function (idx, role) {
          var btn = doc.createElement("button");
          btn.type = "button";
          btn.className = "role-pill";
          btn.textContent = role.label;
          btn.addEventListener("click", function () {
            activeRoleIdx = idx;
            syncRoleUI();
          });
          heroRolesEl.appendChild(btn);
        })(r, roles[r]);
      }
      syncRoleUI();
    }

    if (heroPillarsEl && Array.isArray(hero.pillars)) {
      clearNode(heroPillarsEl);
      for (var p = 0; p < hero.pillars.length; p += 1) {
        var pil = hero.pillars[p];
        var card = doc.createElement("div");
        card.className = "pillar-card";
        var h3 = doc.createElement("h3");
        h3.textContent = pil.title;
        var desc = doc.createElement("p");
        desc.textContent = pil.desc;
        card.appendChild(h3);
        card.appendChild(desc);
        heroPillarsEl.appendChild(card);
      }
    }

    // 弹窗与图片灯箱状态管理
    var modal = doc.getElementById("project-modal");
    var modalTitle = doc.getElementById("modal-title");
    var modalSubtitle = doc.getElementById("modal-subtitle");
    var modalTabs = doc.getElementById("modal-tabs");
    var modalBody = doc.getElementById("modal-body");
    var modalCloseBtn = doc.getElementById("modal-close");

    var lightbox = doc.getElementById("image-lightbox");
    var lightboxImg = doc.getElementById("lightbox-img");
    var lightboxCaption = doc.getElementById("lightbox-caption");
    var lightboxCloseBtn = doc.getElementById("lightbox-close");

    function updateScrollLock() {
      var anyOpen = (modal && !modal.hidden) || (lightbox && !lightbox.hidden);
      doc.body.style.overflow = anyOpen ? "hidden" : "";
    }

    function openLightbox(src, alt, caption) {
      if (!lightbox || !lightboxImg) return;
      lightboxImg.setAttribute("src", src || "");
      lightboxImg.setAttribute("alt", alt || "");
      if (lightboxCaption) lightboxCaption.textContent = caption || alt || "";
      lightbox.hidden = false;
      updateScrollLock();
    }

    function closeLightbox() {
      if (!lightbox) return;
      lightbox.hidden = true;
      updateScrollLock();
    }

    function closeModal() {
      if (!modal) return;
      modal.hidden = true;
      updateScrollLock();
    }

    function openProjectModal(project) {
      if (!modal || !modalBody || !modalTabs) return;
      if (modalTitle) modalTitle.textContent = project.title || "";
      if (modalSubtitle) modalSubtitle.textContent = project.subtitle || "";

      var tabs = Array.isArray(project.tabs) ? project.tabs : [];
      var activeTabIdx = 0;

      function renderActiveTab() {
        clearNode(modalBody);
        var tabBtns = modalTabs.querySelectorAll("button");
        for (var i = 0; i < tabBtns.length; i += 1) {
          tabBtns[i].className = i === activeTabIdx ? "modal-tab-btn is-active" : "modal-tab-btn";
          tabBtns[i].setAttribute("aria-selected", i === activeTabIdx ? "true" : "false");
        }
        var currentTab = tabs[activeTabIdx];
        if (!currentTab || !Array.isArray(currentTab.blocks)) return;
        for (var b = 0; b < currentTab.blocks.length; b += 1) {
          var blockEl = renderBlock(currentTab.blocks[b], doc, widgets, openLightbox);
          if (blockEl) modalBody.appendChild(blockEl);
        }
      }

      clearNode(modalTabs);
      for (var t = 0; t < tabs.length; t += 1) {
        (function (idx, tabObj) {
          var tBtn = doc.createElement("button");
          tBtn.type = "button";
          tBtn.className = "modal-tab-btn";
          tBtn.setAttribute("role", "tab");
          tBtn.textContent = tabObj.label || "";
          tBtn.addEventListener("click", function () {
            activeTabIdx = idx;
            renderActiveTab();
          });
          modalTabs.appendChild(tBtn);
        })(t, tabs[t]);
      }

      renderActiveTab();
      modal.hidden = false;
      updateScrollLock();
    }

    if (modalCloseBtn) modalCloseBtn.addEventListener("click", closeModal);
    if (lightboxCloseBtn) lightboxCloseBtn.addEventListener("click", closeLightbox);

    if (modal) {
      modal.addEventListener("click", function (ev) {
        if (ev.target === modal) closeModal();
      });
    }
    if (lightbox) {
      lightbox.addEventListener("click", function (ev) {
        if (ev.target === lightbox) closeLightbox();
      });
    }

    doc.addEventListener("keydown", function (ev) {
      if (ev.key !== "Escape") return;
      if (lightbox && !lightbox.hidden) {
        closeLightbox();
        return;
      }
      if (modal && !modal.hidden) {
        closeModal();
      }
    });

    // 作品筛选与卡片渲染
    var filterBar = doc.getElementById("project-filters");
    var projectsGrid = doc.getElementById("projects-grid");
    var allProjects = Array.isArray(data.projects) ? data.projects : [];
    var categories = ["全部", "产品落地", "产品拆解"];
    var activeCategory = "全部";

    function renderProjectsGrid() {
      if (!projectsGrid) return;
      clearNode(projectsGrid);

      if (filterBar) {
        var fBtns = filterBar.querySelectorAll("button");
        for (var i = 0; i < fBtns.length; i += 1) {
          var catName = fBtns[i].getAttribute("data-category");
          fBtns[i].className = catName === activeCategory ? "filter-btn is-active" : "filter-btn";
        }
      }

      var list = filterProjects(allProjects, activeCategory);
      if (!list.length) {
        var emptyBox = doc.createElement("div");
        emptyBox.className = "projects-empty";
        emptyBox.textContent = "该分类暂无已发布案例，后续新增产品拆解后会自动展示在这里。";
        projectsGrid.appendChild(emptyBox);
        return;
      }

      for (var pIdx = 0; pIdx < list.length; pIdx += 1) {
        (function (proj) {
          var card = doc.createElement("article");
          card.className = "project-card";

          var metaRow = doc.createElement("div");
          metaRow.className = "project-meta";
          var catBadge = doc.createElement("span");
          catBadge.className = "project-cat";
          catBadge.textContent = proj.category || "";
          var periodSpan = doc.createElement("span");
          periodSpan.className = "project-period";
          periodSpan.textContent = proj.period || "";
          metaRow.appendChild(catBadge);
          metaRow.appendChild(periodSpan);
          card.appendChild(metaRow);

          var titleEl = doc.createElement("h3");
          titleEl.className = "project-title";
          titleEl.textContent = proj.title || "";
          card.appendChild(titleEl);

          var subEl = doc.createElement("p");
          subEl.className = "project-subtitle";
          subEl.textContent = proj.subtitle || "";
          card.appendChild(subEl);

          var sumEl = doc.createElement("p");
          sumEl.className = "project-summary";
          sumEl.textContent = proj.summary || "";
          card.appendChild(sumEl);

          if (Array.isArray(proj.metrics) && proj.metrics.length) {
            var mGrid = doc.createElement("div");
            mGrid.className = "project-metrics";
            for (var m = 0; m < proj.metrics.length; m += 1) {
              var mBox = doc.createElement("div");
              mBox.className = "metric-item";
              var mLab = doc.createElement("span");
              mLab.className = "metric-label";
              mLab.textContent = proj.metrics[m].label;
              var mVal = doc.createElement("strong");
              mVal.className = "metric-val";
              mVal.textContent = proj.metrics[m].value;
              mBox.appendChild(mLab);
              mBox.appendChild(mVal);
              mGrid.appendChild(mBox);
            }
            card.appendChild(mGrid);
          }

          if (Array.isArray(proj.tags) && proj.tags.length) {
            var tagsWrap = doc.createElement("div");
            tagsWrap.className = "project-tags";
            for (var t = 0; t < proj.tags.length; t += 1) {
              var tag = doc.createElement("span");
              tag.className = "tag-chip";
              tag.textContent = proj.tags[t];
              tagsWrap.appendChild(tag);
            }
            card.appendChild(tagsWrap);
          }

          var footer = doc.createElement("div");
          footer.className = "project-footer";

          var actionsWrap = doc.createElement("div");
          actionsWrap.className = "project-actions";

          var hasLiveLink = Boolean(proj.liveUrl && isSafeHref(proj.liveUrl));
          if (hasLiveLink) {
            var liveAnchor = doc.createElement("a");
            liveAnchor.className = "btn btn-primary";
            liveAnchor.setAttribute("href", proj.liveUrl);
            liveAnchor.textContent = proj.liveLabel || "直接在线体验 ↗";
            actionsWrap.appendChild(liveAnchor);
          }

          var openBtn = doc.createElement("button");
          openBtn.type = "button";
          openBtn.className = hasLiveLink ? "btn btn-secondary" : "btn btn-primary";
          openBtn.textContent = proj.ctaLabel || "查看产品案例与在线仿真";
          openBtn.addEventListener("click", function () {
            openProjectModal(proj);
          });
          actionsWrap.appendChild(openBtn);
          footer.appendChild(actionsWrap);

          if (proj.repo && proj.repo.label) {
            var repoEl = doc.createElement("span");
            repoEl.className = proj.repo.isPublic ? "repo-status" : "repo-status is-private";
            repoEl.textContent = proj.repo.label;
            footer.appendChild(repoEl);
          }

          card.appendChild(footer);
          projectsGrid.appendChild(card);
        })(list[pIdx]);
      }
    }

    if (filterBar) {
      clearNode(filterBar);
      for (var cIdx = 0; cIdx < categories.length; cIdx += 1) {
        (function (cat) {
          var fBtn = doc.createElement("button");
          fBtn.type = "button";
          fBtn.className = "filter-btn";
          fBtn.setAttribute("data-category", cat);
          fBtn.textContent = cat;
          fBtn.addEventListener("click", function () {
            activeCategory = cat;
            renderProjectsGrid();
          });
          filterBar.appendChild(fBtn);
        })(categories[cIdx]);
      }
    }
    renderProjectsGrid();

    // 能力矩阵渲染
    var caps = data.capabilities || {};
    var valTitle = doc.getElementById("cap-validated-title");
    var valList = doc.getElementById("cap-validated-list");
    var expTitle = doc.getElementById("cap-exploring-title");
    var expList = doc.getElementById("cap-exploring-list");

    if (valTitle) valTitle.textContent = caps.validatedTitle || "";
    if (expTitle) expTitle.textContent = caps.exploringTitle || "";

    function renderCapList(container, items) {
      if (!container || !Array.isArray(items)) return;
      clearNode(container);
      for (var i = 0; i < items.length; i += 1) {
        var li = doc.createElement("li");
        li.className = "cap-item";
        var strong = doc.createElement("strong");
        strong.textContent = items[i].name || "";
        var p = doc.createElement("p");
        p.textContent = items[i].detail || "";
        li.appendChild(strong);
        li.appendChild(p);
        container.appendChild(li);
      }
    }
    renderCapList(valList, caps.validated);
    renderCapList(expList, caps.exploring);

    // 隐私开关控制：履历时间线与联系方式
    var visibility = visibleSections(data);
    var timelineSec = doc.getElementById("timeline");
    var timelineList = doc.getElementById("timeline-list");
    var navTimeline = doc.getElementById("nav-timeline");

    if (timelineSec) {
      timelineSec.hidden = !visibility.timeline;
      if (navTimeline) navTimeline.hidden = !visibility.timeline;
      if (visibility.timeline && timelineList) {
        clearNode(timelineList);
        for (var ti = 0; ti < data.timeline.items.length; ti += 1) {
          var tObj = data.timeline.items[ti];
          var row = doc.createElement("div");
          row.className = "timeline-row";
          var period = doc.createElement("span");
          period.className = "timeline-period";
          period.textContent = tObj.period || "";
          var title = doc.createElement("strong");
          title.textContent = tObj.title || "";
          var det = doc.createElement("p");
          det.textContent = tObj.detail || "";
          row.appendChild(period);
          row.appendChild(title);
          row.appendChild(det);
          timelineList.appendChild(row);
        }
      }
    }

    var contactNote = doc.getElementById("contact-note");
    var contactGithub = doc.getElementById("contact-github");
    var contactDetails = doc.getElementById("contact-details");
    var contact = data.contact || {};

    if (contactNote) contactNote.textContent = contact.note || "";
    if (contactGithub && isSafeHref(contact.github)) {
      contactGithub.setAttribute("href", contact.github);
    }

    if (contactDetails) {
      clearNode(contactDetails);
      contactDetails.hidden = !visibility.contactDetails;
      if (visibility.contactDetails) {
        if (visibility.fields.indexOf("realName") !== -1) {
          var nameRow = doc.createElement("div");
          nameRow.className = "contact-field";
          nameRow.textContent = "称呼：" + contact.realName;
          contactDetails.appendChild(nameRow);
        }
        if (visibility.fields.indexOf("email") !== -1) {
          var emailRow = doc.createElement("div");
          emailRow.className = "contact-field contact-email-row";

          var emailInput = doc.createElement("input");
          emailInput.type = "text";
          emailInput.readOnly = true;
          emailInput.className = "contact-copy-input";
          emailInput.value = contact.email;
          emailInput.setAttribute("aria-label", "求职联系邮箱");

          var copyBtn = doc.createElement("button");
          copyBtn.type = "button";
          copyBtn.className = "btn btn-secondary";
          copyBtn.textContent = "复制邮箱";

          var statusMsg = doc.createElement("span");
          statusMsg.className = "copy-status";

          copyBtn.addEventListener("click", function () {
            if (global.navigator && global.navigator.clipboard && typeof global.navigator.clipboard.writeText === "function") {
              global.navigator.clipboard.writeText(contact.email).then(
                function () {
                  statusMsg.textContent = "已复制邮箱";
                },
                function () {
                  emailInput.focus();
                  emailInput.select();
                  statusMsg.textContent = "已选中邮箱，请按 Ctrl+C 手动复制";
                }
              );
            } else {
              emailInput.focus();
              emailInput.select();
              statusMsg.textContent = "已选中邮箱，请按 Ctrl+C 手动复制";
            }
          });

          emailRow.appendChild(emailInput);
          emailRow.appendChild(copyBtn);
          emailRow.appendChild(statusMsg);
          contactDetails.appendChild(emailRow);
        }
        if (visibility.fields.indexOf("wechat") !== -1) {
          var wxRow = doc.createElement("div");
          wxRow.className = "contact-field";
          wxRow.textContent = "微信：" + contact.wechat;
          contactDetails.appendChild(wxRow);
        }
      }
    }

    var footerNote = doc.getElementById("footer-note");
    if (footerNote && data.meta) {
      footerNote.textContent = data.meta.footerNote || "";
    }
  }

  global.PORTFOLIO_APP = {
    renderBlock: renderBlock,
    filterProjects: filterProjects,
    visibleSections: visibleSections,
    initPortfolioApp: initPortfolioApp
  };

  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", function () {
      initPortfolioApp(document, global.PORTFOLIO_DATA, global.PORTFOLIO_WIDGETS || {});
    });
  }
})(typeof window !== "undefined" ? window : globalThis);
