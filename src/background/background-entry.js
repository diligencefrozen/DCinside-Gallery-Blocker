// Unified Manifest V3 background entry for Chromium and Firefox.
// Dependencies expose their APIs on globalThis so the existing background code stays shared.
import "../shared/settings-schema.js";
import "../shared/block-stats-history.js";
import "../shared/release-version.js";
import "../shared/dcbest-settings.js";
import "../shared/storage/user-block-store.js";
import "./content-script-profiles.js";
import "./preview-comment.js";
import "./preview-vote.js";
import "./gallery-monitor.js";
import "./background.js";
import "./settings-history.js";
import "./activity-queue.js";
import "./activity-navigation.js";
