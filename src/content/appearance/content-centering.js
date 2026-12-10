// Wide board mode. Preserve the native desktop shell and expand the reading column.
(() => {
  const cache = globalThis.DCBRuntimeSettingsCache;
  // Keep the persisted key for existing settings and backups.
  const key = "contentCenteringEnabled";
  let sheet;
  function apply(enabled) {
    if (enabled !== true) {
      sheet?.remove();
      sheet = null;
      return;
    }
    if (sheet?.isConnected) return;
    sheet = document.createElement("style");
    sheet.id = "dcb-board-wide-style";
    sheet.dataset.dcbOwned = "board-wide";
    sheet.textContent = `
      #top:is(.list_wrap,.view_wrap) > .wrap_inner:has(> #container) {
        width: auto !important;
        --dcb-board-width: 1050px;
      }
      #top.width1160 > .wrap_inner:has(> #container) {
        --dcb-board-width: 1160px;
      }
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container {
        width: min(100%, 100vw, var(--dcb-board-width)) !important;
        min-width: 0 !important;
        max-width: 100% !important;
        box-sizing: border-box;
        margin-inline-start: max(0px, calc((min(100%, 100vw) - var(--dcb-board-width)) / 2)) !important;
        margin-inline-end: auto !important;
      }
      /* Only the native sidebar, not similar elements inside a post or preview. */
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .right_content {
        display: none !important;
      }
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > :is(.left_content,.writing_view_box) {
        float: none !important;
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        margin-inline: 0 !important;
        box-sizing: border-box;
      }
      /* The minor/mini/person intro and list controls have their own native fixed widths.
         Expand only the structural wrappers; leave native popups and media dimensions alone. */
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content :is(.issue_wrap,.issuebox.gallery_box,.issue_contentbox,.minor_intro_box,.mini_intro_box,.person_intro_box,.list_array_option,.list_bottom_btnbox,.bottom_paging_box,.list_search) {
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        box-sizing: border-box;
      }
      /* The rank card is a SIBLING of the intro in actual minor galleries.
         Reserve its native width before distributing the remaining space. */
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content .issue_contentbox:has(> :is(.minor_intro_box,.mini_intro_box,.person_intro_box)):has(> .minor_ranking_box) {
        display: flex;
        flex-wrap: wrap;
        align-items: stretch;
        height: auto !important;
      }
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content .issue_contentbox:has(> .minor_ranking_box)::after {
        display: none;
      }
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content .issue_contentbox:has(> .minor_ranking_box) > :is(.minor_intro_box,.mini_intro_box,.person_intro_box) {
        width: auto !important;
        flex: 1 1 560px;
        float: none !important;
      }
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content .issue_contentbox > .minor_ranking_box {
        flex: 0 0 auto;
        float: none !important;
        margin-inline-start: auto;
        max-width: 100% !important;
        box-sizing: border-box;
      }
      /* Keep the intro's image/description and manager information side by side.
         Allow narrow windows to wrap. Leave popups and hide rules untouched. */
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content .issue_contentbox :is(.minor_intro_box,.mini_intro_box,.person_intro_box):has(> .img_contbox):has(> .info_contbox) {
        display: flex;
        flex-wrap: wrap;
        align-items: stretch;
        height: auto !important;
      }
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content .issue_contentbox :is(.minor_intro_box,.mini_intro_box,.person_intro_box):has(> .img_contbox):has(> .info_contbox)::after {
        display: none;
      }
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content .issue_contentbox :is(.minor_intro_box,.mini_intro_box,.person_intro_box) > :is(.img_contbox,.info_contbox) {
        width: auto !important;
        min-width: 0 !important;
        max-width: 100% !important;
        box-sizing: border-box;
        float: none !important;
      }
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content .issue_contentbox :is(.minor_intro_box,.mini_intro_box,.person_intro_box) > .img_contbox {
        flex: 2 1 320px;
      }
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content .issue_contentbox :is(.minor_intro_box,.mini_intro_box,.person_intro_box) > .info_contbox {
        flex: 1 1 240px;
      }
      /* Explicit grid tracks prevent a floated description with auto width from
         dropping under the cover. Mini galleries have an extra rank-info row. */
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content .issue_contentbox .img_contbox:has(> .bgcover):has(> .mintro_txtbox) {
        display: grid;
        grid-template-columns: max-content minmax(0, 1fr);
        grid-template-rows: minmax(0, auto);
        align-content: start;
        align-items: start;
        column-gap: 12px;
      }
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content .issue_contentbox .img_contbox:has(> .bgcover):has(> .mintro_txtbox)::after {
        display: none;
      }
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content .issue_contentbox .img_contbox > .bgcover {
        grid-column: 1;
        grid-row: 1 / span 2;
        margin-inline-end: 0 !important;
      }
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content .issue_contentbox .img_contbox > :is(.mintro_txtbox,.mini_info) {
        grid-column: 2;
        grid-row: 1;
        width: auto !important;
        min-width: 0 !important;
        max-width: 100% !important;
        margin-inline: 0 !important;
        float: none !important;
        box-sizing: border-box;
      }
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content .issue_contentbox .img_contbox:has(> .mini_info) > .mintro_txtbox {
        grid-row: 2;
      }
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content .issue_contentbox .img_contbox .mintro_txtbox {
        overflow-wrap: anywhere;
      }
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content .issue_contentbox .info_contbox > .inner {
        width: auto !important;
        max-width: 100% !important;
        box-sizing: border-box;
      }
      /* Keep the site's tabs, category menus and popup anchors; move the native
         page-size/write controls to the actual right edge of the expanded toolbar. */
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content .list_array_option > :is(.left_box,.array_tab,.list_array) {
        width: auto !important;
        max-width: 100% !important;
        box-sizing: border-box;
      }
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content .list_array_option > .right_box {
        float: right !important;
        width: auto !important;
        max-width: 100% !important;
        margin-inline-start: auto !important;
        margin-inline-end: 0 !important;
        box-sizing: border-box;
      }
      /* Expand fixed-width board/article wrappers, without resizing user media or controls. */
      #top:is(.list_wrap,.view_wrap) > .wrap_inner > #container > .left_content :is(.gall_listwrap,.gall_list,.gallview_wrap,.gallview_head,.gallview_contents,.view_content_wrap,.writing_view_box,.write_div,#write_div,.comment_wrap,#comment_wrap,#comment_box,.cmt_write_box) {
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        box-sizing: border-box;
      }
    `;
    (document.head || document.documentElement).append(sheet);
  }
  cache.onChanged.addListener((changes, area) => {
    if (area === "sync" && changes[key]) apply(changes[key].newValue);
  });
  cache.get({ [key]: false }, values => apply(values[key]));
})();
