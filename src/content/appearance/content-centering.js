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
      /* Wide mode only: hide the native overlay and wing ads that cover the
         expanded board. The wing containers can be outside #top. This is a
         visual override only; no requests are blocked or DOM nodes removed. */
      body:has(#top:is(.list_wrap,.view_wrap) > .wrap_inner > #container)
        :is(#ad-layer, #ad-pop-layer, #ad-pop-layer-closer,
            .ad_left_wing_list_top, .ad_left_wing_right_top,
            [data-ad="GLWL"], [data-ad="GLWR"]) {
        display: none !important;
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
      /* Compact gallery headers: remove the list-top banner and its reserved space.
         Keep the native introduction, rank card and popup contents intact. */
      #top.list_wrap > .wrap_inner > #container > .left_content .issue_wrap .banner_box {
        display: none !important;
      }
      #top.list_wrap > .wrap_inner > #container > .left_content :is(.issue_wrap,.issue_wrap > .gallery_box,.issue_wrap .issue_contentbox) {
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        padding-bottom: 0 !important;
        margin-bottom: 0 !important;
      }
      /* Keep the introduction in normal flow. A fixed 152px height can leave
         the image box extending over the next article and intercepting clicks.
         Let the intro grow with its contents, including wrapped descriptions. */
      #top.list_wrap > .wrap_inner > #container > .left_content .issue_contentbox :is(.minor_intro_box,.mini_intro_box,.person_intro_box):has(> .img_contbox):has(> .info_contbox) {
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        box-sizing: border-box !important;
      }
      @media (min-width: 900px) {
        #top.list_wrap > .wrap_inner > #container > .left_content .issue_contentbox > .minor_intro_box:has(> .img_contbox):has(> .info_contbox) {
          min-height: 152px !important;
        }
      }
      /* Hit testing identified .img_contbox itself above the toolbar. Reset
         native out-of-flow offsets and confine its stacking level, without
         disabling pointer events on the cover or its interactive children. */
      #top.list_wrap > .wrap_inner > #container > .left_content .issue_contentbox :is(.minor_intro_box,.mini_intro_box,.person_intro_box):has(> .img_contbox):has(> .info_contbox) > .img_contbox {
        position: relative !important;
        inset: auto !important;
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        z-index: 0 !important;
      }
      /* Keep the entire toolbar inside the list width. Native floats and
         positioned write buttons can otherwise overflow the right edge. */
      #top.list_wrap > .wrap_inner > #container > .left_content .list_array_option:has(.output_array) {
        display: flex !important;
        flex-wrap: wrap !important;
        align-items: center !important;
        justify-content: flex-start;
        position: relative !important;
        /* The compacted gallery header or list sibling can retain a transparent
           positioned layer over the toolbar. Keep native controls above it. */
        z-index: 10 !important;
        pointer-events: auto !important;
        overflow: visible !important;
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        height: auto !important;
        min-height: 32px !important;
        box-sizing: border-box !important;
      }
      /* Native tabs and subject filters must participate in the same layout.
         In particular, .center_box may retain an absolute offset from the
         original fixed-width toolbar, leaving an invisible overlapping box. */
      #top.list_wrap > .wrap_inner > #container > .left_content .list_array_option:has(.output_array) > :is(.left_box,.array_tab,.list_array,.center_box) {
        float: none !important;
        position: relative !important;
        inset: auto !important;
        width: auto !important;
        min-width: 0 !important;
        max-width: 100% !important;
        flex: 0 1 auto !important;
        margin-inline: 0 !important;
        box-sizing: border-box;
        overflow: visible !important;
      }
      #top.list_wrap > .wrap_inner > #container > .left_content .list_array_option:has(.output_array) > :is(.array_tab,.left_box) {
        flex-shrink: 0 !important;
      }
      /* Preserve the native inline handlers and popup anchors. The subject
         list lives inside .center_box > .inner in minor galleries. */
      #top.list_wrap > .wrap_inner > #container > .left_content .list_array_option:has(.output_array) > .center_box > .inner {
        position: relative !important;
        overflow: visible !important;
        pointer-events: auto !important;
      }
      #top.list_wrap > .wrap_inner > #container > .left_content .list_array_option:has(.output_array) :is(.array_tab button,.list_array a,.center_box a,.btn_subject_more,.select_area a,.option_box a,.btn_write) {
        pointer-events: auto !important;
      }
      /* Decorative/clearfix pseudo-elements must never intercept a click.
         Keep native handlers and dropdowns intact. */
      #top.list_wrap > .wrap_inner > #container > .left_content .list_array_option:has(.output_array)::before,
      #top.list_wrap > .wrap_inner > #container > .left_content .list_array_option:has(.output_array) > :is(.left_box,.array_tab,.list_array,.center_box,.right_box,.output_array)::before,
      #top.list_wrap > .wrap_inner > #container > .left_content .list_array_option:has(.output_array) > :is(.left_box,.array_tab,.list_array,.center_box,.right_box,.output_array)::after {
        pointer-events: none !important;
      }
      #top.list_wrap > .wrap_inner > #container > .left_content .list_array_option:has(.output_array)::after,
      #top.list_wrap > .wrap_inner > #container > .left_content .list_array_option .output_array::after {
        display: none !important;
      }
      #top.list_wrap > .wrap_inner > #container > .left_content .list_array_option > .right_box:has(.output_array),
      #top.list_wrap > .wrap_inner > #container > .left_content .list_array_option > .output_array {
        position: relative !important;
        inset: auto !important;
        float: none !important;
        display: flex !important;
        flex: 0 0 auto !important;
        align-items: center !important;
        justify-content: flex-end !important;
        width: max-content !important;
        min-width: 0 !important;
        max-width: 100% !important;
        height: auto !important;
        min-height: 32px !important;
        margin: 0 0 0 auto !important;
        padding: 0 !important;
        box-sizing: border-box !important;
        transform: none !important;
      }
      #top.list_wrap > .wrap_inner > #container > .left_content .list_array_option .output_array {
        display: flex !important;
        align-items: center !important;
        justify-content: flex-end !important;
        flex: 0 0 auto !important;
        position: relative !important;
        inset: auto !important;
        float: none !important;
        width: max-content !important;
        min-width: 0 !important;
        max-width: 100% !important;
        height: auto !important;
        margin: 0 0 0 auto !important;
        padding: 0 !important;
        box-sizing: border-box !important;
        gap: 4px;
        transform: none !important;
      }
      #top.list_wrap > .wrap_inner > #container > .left_content .list_array_option .output_array > :is(.array_num,.switch_btnbox) {
        position: relative !important;
        inset: auto !important;
        float: none !important;
        flex: 0 0 auto !important;
        margin: 0 !important;
        padding-block: 0 !important;
        align-self: center;
        box-sizing: border-box !important;
        transform: none !important;
      }
      /* Reserve the actual width of the write button, including its icon.
         Keep the dropdown anchored to its own array_num container. */
      #top.list_wrap > .wrap_inner > #container > .left_content .list_array_option .output_array > .switch_btnbox {
        display: flex !important;
        align-items: center !important;
        width: max-content !important;
        min-width: max-content !important;
        max-width: none !important;
        height: auto !important;
        padding: 0 !important;
        white-space: nowrap !important;
      }
      #top.list_wrap > .wrap_inner > #container > .left_content .list_array_option .output_array > .switch_btnbox > .btn_write {
        position: relative !important;
        inset: auto !important;
        float: none !important;
        display: inline-block !important;
        flex: 0 0 auto !important;
        width: auto !important;
        min-width: max-content !important;
        max-width: none !important;
        margin: 0 !important;
        box-sizing: border-box !important;
        white-space: nowrap !important;
        transform: none !important;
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
