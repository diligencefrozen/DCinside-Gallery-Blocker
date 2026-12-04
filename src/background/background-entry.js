// Unified Manifest V3 background entry for Chromium and Firefox.
// Dependencies expose their APIs on globalThis so the existing background code stays shared.
import "../shared/block-stats-history.js";
import "../shared/release-version.js";
import "../shared/dcbest-settings.js";
import "../shared/storage/user-block-store.js";
import "../shared/detection-config.js";
import "../../vendor/detector/inference-runtime.mjs";
import "./text-detection.js";
import "./content-script-profiles.js";
import "./preview-comment.js";
import "./preview-vote.js";
import "./background.js";
import "./activity-queue.js";
import "./activity-navigation.js";
