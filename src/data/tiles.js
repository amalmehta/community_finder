/* community_finder — where the map's tiles come from (2026-12-19).
 *
 * The one place that names the tile source. src/map.js draws from `url`;
 * server/app.js builds its Content-Security-Policy from `url`'s host; and
 * `npm run stamp` writes the same host into index.html's policy, so the
 * three cannot drift. The tests fail if they do.
 *
 * OpenStreetMap's own tile servers are for light use, which a small launch
 * is. For real traffic, switch to a provider (DEPLOY.md, "Map tiles"):
 *
 *   1. Make an account with the provider and a key restricted to the site's
 *      domain. A tile key ships in the page, as every web map's does; the
 *      domain restriction is what protects it.
 *   2. Put the provider's raster URL template here, key included. Only {z}
 *      {x} {y} are replaced per tile: no {s} or {r}.
 *   3. Set name, attribution and privacyUrl to the provider's, as its terms
 *      ask, and change the provider, host and policy link in privacy.html.
 *   4. npm run stamp, then npm test.
 */
(function (g) {
  'use strict';
  var FYC = g.FYC || require('./core.js');

  FYC.TILES = {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    name: 'OpenStreetMap',
    attribution: '\u00a9 OpenStreetMap contributors',
    attributionUrl: 'https://www.openstreetmap.org/copyright',
    privacyUrl: 'https://osmfoundation.org/wiki/Privacy_Policy'
  };

  /** The origin tiles are loaded from, for the content policies. */
  FYC.TILES.host = (function (u) {
    var m = /^(https:\/\/[^/?#]+)/.exec(u);
    return m ? m[1] : null;
  })(FYC.TILES.url);

  g.FYC = FYC;
  if (typeof module !== 'undefined' && module.exports) module.exports = FYC.TILES;
})(typeof globalThis !== 'undefined' ? globalThis : this);
