import { Actor } from 'apify';
import { chromium } from 'playwright';

// `document` and `navigator` are browser globals. They never exist in this Node
// process - they are referenced only inside the callbacks passed to
// page.evaluate(), page.waitForFunction() and page.addInitScript(), which
// Playwright serialises and runs inside the page. Declaring them here keeps
// no-undef switched on (a typo like `documnet` is still an error) while telling
// ESLint these two are legitimately available where they are used.
/* global document, navigator */

// Multi-language support for button text detection
const FOLLOW_TEXTS = [
  'Follow', 'follow', 'FOLLOW',
  'Seguir', 'seguir',           // Spanish, Portuguese
  'Suivre', 'suivre',           // French
  'Folgen', 'folgen',           // German
  'Segui', 'segui',             // Italian
  'Volgen', 'volgen',           // Dutch
  'Følg', 'følg',               // Danish, Norwegian
  'Följa', 'följa',             // Swedish
  'Seuraa', 'seuraa',           // Finnish
  'Obserwuj', 'obserwuj',       // Polish
  'Sledovat', 'sledovat',       // Czech
  'Takip Et', 'takip et',       // Turkish
  'Ακολούθησε',                 // Greek
  'Подписаться',                // Russian
  'フォローする',                // Japanese
  '팔로우',                      // Korean
  '关注', '關注',                // Chinese (Simplified/Traditional)
  'متابعة',                     // Arabic
  'עקוב',                       // Hebrew
  'ติดตาม',                     // Thai
  'Theo dõi',                   // Vietnamese
];

const FOLLOWING_TEXTS = [
  'Following', 'following', 'FOLLOWING',
  'Siguiendo', 'siguiendo',     // Spanish
  'Seguindo', 'seguindo',       // Portuguese
  'Abonné', 'abonné',           // French
  'Abonniert', 'abonniert',     // German
  'Segui già', 'segui già',     // Italian
  'Volgend', 'volgend',         // Dutch
  'Følger', 'følger',           // Danish, Norwegian
  'Följer', 'följer',           // Swedish
  'Seurataan', 'seurataan',     // Finnish
  'Obserwujesz',                // Polish
  'Sledujete',                  // Czech
  'Takip Ediyorsun',            // Turkish
  'Ακολουθείς',                 // Greek
  'Подписки',                   // Russian
  'フォロー中',                  // Japanese
  '팔로잉',                      // Korean
  '正在关注', '正在關注',        // Chinese
  'متابَع',                     // Arabic
  'עוקב/ת',                     // Hebrew
  'กำลังติดตาม',                // Thai
  'Đang theo dõi',              // Vietnamese
];

const REQUESTED_TEXTS = [
  'Requested', 'requested', 'REQUESTED',
  'Solicitado', 'solicitado',   // Spanish, Portuguese
  'Demandé', 'demandé',         // French
  'Angefragt', 'angefragt',     // German
  'Richiesto', 'richiesto',     // Italian
  'Aangevraagd',                // Dutch
  'Anmodet', 'Forespurt',       // Danish, Norwegian
  'Begärd', 'begärd',           // Swedish
  'Pyydetty',                   // Finnish
  'Wysłano prośbę',             // Polish
  'Požadováno',                 // Czech
  'İstendi',                    // Turkish
  'Αίτημα',                     // Greek
  'Запрошено',                  // Russian
  'リクエスト済み',              // Japanese
  '요청됨',                      // Korean
  '已请求', '已請求',            // Chinese
  'تم الطلب',                   // Arabic
  'נשלחה בקשה',                 // Hebrew
  'ส่งคำขอแล้ว',                // Thai
  'Đã yêu cầu',                 // Vietnamese
];

// Platform tokens exactly as real Chrome sends them. Chrome freezes the macOS token
// at 10_15_7 and still reports Intel on Apple Silicon, so these are literal, not
// derived. Production is the Linux container; darwin/win32 matter because
// LOCAL_TESTING.md documents running `node src/main.js` straight off a dev machine.
const CHROME_PLATFORM_TOKENS = {
  linux: 'X11; Linux x86_64',
  darwin: 'Macintosh; Intel Mac OS X 10_15_7',
  win32: 'Windows NT 10.0; Win64; x64',
};

// Build a user agent that matches the browser we actually launched. A hardcoded UA
// drifts out of sync on every Playwright bump, and one that disagrees with the engine,
// the platform or the Client Hints headers is a far stronger automation signal than
// the webdriver flag we strip after launch. Playwright sets sec-ch-ua and
// sec-ch-ua-platform from the real browser and host, and neither can be overridden
// from newContext(), so the UA has to agree with both.
const buildUserAgent = (browser) => {
  const chromeMajor = browser.version().split('.')[0];
  const platformToken = CHROME_PLATFORM_TOKENS[process.platform] ?? CHROME_PLATFORM_TOKENS.linux;
  return `Mozilla/5.0 (${platformToken}) AppleWebKit/537.36 (KHTML, like Gecko) `
    + `Chrome/${chromeMajor}.0.0.0 Safari/537.36`;
};

// Initialize the actor on the Apify platform
await Actor.init();

try {
  // Get input - with fallback for local testing
  let input = await Actor.getInput() || {};

  // For local testing, allow input from environment variables
  if (Object.keys(input).length === 0 && process.env.APIFY_TEST_INPUT) {
    input = JSON.parse(process.env.APIFY_TEST_INPUT);
  }

  const {
    sessionCookie,
    usersToFollow = [],
    maxFollowsPerRun = 20,
    delayBetweenFollows = 15,
    randomDelayVariation = 5,
    accountType = 'mature',
    proxyConfiguration,
  } = input;

  // Validate required input
  if (!sessionCookie) {
    throw new Error('sessionCookie is required');
  }

  const logger = {
    info: (msg) => console.log(`[INFO] ${msg}`),
    error: (msg) => console.error(`[ERROR] ${msg}`),
    warning: (msg) => console.warn(`[WARNING] ${msg}`),
  };

  logger.info('Instagram Auto Follow Actor started');
  logger.info(`Account type: ${accountType}`);
  logger.info(`Max follows per run: ${maxFollowsPerRun}`);
  logger.info(`Delay between follows: ${delayBetweenFollows}s (+-${randomDelayVariation}s)`);

  // Initialize storage
  const dataset = await Actor.openDataset();
  const keyValueStore = await Actor.openKeyValueStore();

  // State cannot carry between runs here: Actor.openKeyValueStore() with no name
  // returns the run's OWN default store, which Apify creates fresh for every run and
  // discards afterwards. Persisting across runs would need a NAMED store, which in
  // turn requires FULL_PERMISSIONS. This actor stays on limited permissions, so each
  // run works only from the list it is given.
  const targetUsers = [...usersToFollow];

  logger.info(`Total users to process: ${targetUsers.length}`);

  // Configure proxy if provided
  let proxySettings = null;
  if (proxyConfiguration) {
    const proxyConfig = await Actor.createProxyConfiguration(proxyConfiguration);
    if (proxyConfig) {
      const proxyUrl = await proxyConfig.newUrl();
      logger.info(`Using proxy: ${proxyUrl.replace(/:[^:@]+@/, ':****@')}`);

      // Parse proxy URL to extract credentials (format: http://username:password@host:port)
      const proxyUrlObj = new URL(proxyUrl);
      proxySettings = {
        server: `${proxyUrlObj.protocol}//${proxyUrlObj.host}`,
        username: proxyUrlObj.username,
        password: proxyUrlObj.password,
      };
      logger.info(`Proxy server: ${proxySettings.server}, username: ${proxySettings.username}`);
    }
  }

  // Launch Chromium browser with anti-detection
  const launchOptions = {
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-blink-features=AutomationControlled',
      '--disable-infobars',
      '--window-size=1920,1080',
    ],
  };

  if (proxySettings) {
    launchOptions.proxy = proxySettings;
  }

  logger.info('Launching Chromium browser...');
  const browser = await chromium.launch(launchOptions);

  // Create context with realistic browser settings
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    userAgent: buildUserAgent(browser),
    locale: 'en-US',
    timezoneId: 'America/New_York',
  });

  const page = await context.newPage();

  // Remove webdriver flag to avoid detection
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    // Also hide automation indicators
    Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
    Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });
  });

  // Resource types to block - we never need images/media/fonts for button clicking.
  // Defined as a Set so the console error filter can reference the same list.
  const blockedResourceTypes = new Set(['image', 'media', 'font']);

  // Block heavy resources to cut load time and bandwidth. The actor only needs
  // the DOM to find/click buttons, so this dramatically reduces runtime cost.
  await page.route('**/*', (route) => {
    const type = route.request().resourceType();
    if (blockedResourceTypes.has(type)) {
      return route.abort();
    }
    return route.continue();
  });

  // Listen for console messages to debug. Filter out expected noise from resource
  // blocking, but only for generic "Failed to load resource" errors - if the error
  // mentions a specific URL or API endpoint, let it through as it may be important.
  page.on('console', msg => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Only suppress generic resource-failed messages, not API errors
      const isGenericResourceError = text === 'Failed to load resource: net::ERR_FAILED' ||
        text.includes('Permissions policy violation');
      if (isGenericResourceError) {
        return; // Expected noise from resource blocking
      }
      logger.warning(`Browser console error: ${text}`);
    }
  });

  // Set session cookie
  await context.addCookies([
    {
      name: 'sessionid',
      value: sessionCookie,
      domain: '.instagram.com',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    },
  ]);

  logger.info('Session cookie set');

  // Navigate to Instagram. Use 'domcontentloaded' instead of 'networkidle':
  // Instagram polls telemetry endpoints continuously, so the network is never
  // idle and 'networkidle' always burns the full timeout for no benefit.
  try {
    await page.goto('https://www.instagram.com', { waitUntil: 'domcontentloaded', timeout: 30000 });
    logger.info('Instagram home page loaded successfully');
  } catch (e) {
    logger.warning('Instagram home page load timeout, continuing anyway...');
  }

  // Check if we're on the login page (session might be invalid)
  const currentUrl = page.url();
  logger.info(`Current URL: ${currentUrl}`);
  if (currentUrl.includes('/accounts/login')) {
    logger.warning('Redirected to login page - session cookie may be invalid or expired');
  }

  let followCount = 0;
  let alreadyFollowingCount = 0;
  let requestedCount = 0;
  let failedCount = 0;
  let rateLimited = false;
  const results = [];
  const remainingUsers = [];

  // Limit to maxFollowsPerRun
  const usersToProcessThisRun = targetUsers.slice(0, maxFollowsPerRun);
  const usersNotProcessed = targetUsers.slice(maxFollowsPerRun);
  logger.info(`Will follow ${usersToProcessThisRun.length} users in this run`);

  // Process each user (track index for rate-limit recovery)
  for (let userIndex = 0; userIndex < usersToProcessThisRun.length; userIndex++) {
    const username = usersToProcessThisRun[userIndex];
    try {
      logger.info(`Processing user: ${username}`);

      // Navigate to user profile. 'domcontentloaded' returns as soon as the
      // HTML is parsed instead of waiting on Instagram's endless background
      // polling, which previously timed out (~60s) on every single profile.
      const profileUrl = `https://www.instagram.com/${username}/`;
      logger.info(`Navigating to: ${profileUrl}`);
      try {
        await page.goto(profileUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
        logger.info(`Page loaded for ${username}`);
      } catch (error) {
        logger.warning(`Navigation timeout for ${username}, checking if page loaded anyway...`);
      }

      // Debug: Log current URL and page title
      const pageUrl = page.url();
      const pageTitle = await page.title().catch(() => 'unknown');
      logger.info(`Current URL: ${pageUrl}`);
      logger.info(`Page title: ${pageTitle}`);

      // Check for login redirect
      if (pageUrl.includes('/accounts/login')) {
        throw new Error('Session expired - redirected to login page');
      }

      // Wait for the profile's action buttons to render. We look for buttons with
      // text content (not just any button) to avoid resolving early on nav chrome.
      logger.info(`Waiting for profile to load...`);
      await page.waitForFunction(() => {
        const buttons = document.querySelectorAll(
          'header button, header [role="button"], main button, main [role="button"]'
        );
        // Check that at least one button has meaningful text (not just icons)
        for (const btn of buttons) {
          const text = btn.textContent?.trim();
          if (text && text.length > 0 && text.length < 50) {
            return true;
          }
        }
        return false;
      }, { timeout: 15000 }).catch(() => {
        logger.warning(`Timeout waiting for profile buttons, continuing anyway...`);
      });

      // Debug: Log page HTML length to see if content loaded
      const htmlLength = await page.evaluate(() => document.body?.innerHTML?.length || 0).catch(() => 0);
      logger.info(`Page HTML length: ${htmlLength} characters`);

      // Check if profile exists - use multiple detection methods
      const profileExists = await page.evaluate(() => {
        // Method 1: Check for profile name header
        const profileHeader = document.querySelector('h2');
        // Method 2: Check for any main content area
        const mainContent = document.querySelector('main');
        // Method 3: Check for profile section
        const profileSection = document.querySelector('section');

        return !!(profileHeader || mainContent || profileSection);
      }).catch(() => false);

      if (!profileExists) {
        logger.warning(`Profile detection failed, but continuing anyway to check for buttons...`);
      } else {
        logger.info(`Profile found for ${username}`);
      }

      // Scope ALL button lookups to the profile header. Instagram renders
      // "Suggested for you" accounts (each with its own Follow button) elsewhere
      // on the profile page; searching the whole page could grab one of those,
      // click it, and falsely report the target as followed. The target's own
      // Follow/Following/Requested button lives in <header>. Fall back to <main>
      // then the page if the header isn't present (defensive against DOM changes).
      const headerCount = await page.locator('header').count().catch(() => 0);
      const mainCount = await page.locator('main').count().catch(() => 0);
      let scopeName;
      let scope;
      if (headerCount > 0) {
        scope = page.locator('header');
        scopeName = 'header';
      } else if (mainCount > 0) {
        scope = page.locator('main');
        scopeName = 'main';
      } else {
        // Fallback to full page - this risks clicking "Suggested for you" buttons
        scope = page;
        scopeName = 'page';
        logger.warning(`Neither <header> nor <main> found - falling back to full page scope (risk of wrong button)`);
      }
      logger.info(`Button search scope: ${scopeName}`);

      logger.info(`Looking for Follow button...`);

      // Helper function to check if text matches any Follow button text
      // Use startsWith for Following/Requested since button text may include icon text like "FollowingDown chevron icon"
      const isFollowingText = (text) => FOLLOWING_TEXTS.some(t => text.trim().startsWith(t));
      const isRequestedText = (text) => REQUESTED_TEXTS.some(t => text.trim().startsWith(t));
      // For Follow button, check exact match OR startsWith but NOT if it's Following/Requested
      const isFollowText = (text) => {
        const trimmed = text.trim();
        const matchesFollow = FOLLOW_TEXTS.some(t => trimmed === t || trimmed.startsWith(t + ' '));
        return matchesFollow && !isFollowingText(text) && !isRequestedText(text);
      };

      // Look for Follow button - use locator for better resilience
      let actionButton = null;
      let actionButtonFound = false;

      // Strategy 1: Search all buttons AND elements with role="button" (Instagram uses divs with role="button")
      // Single pass: collect button texts for logging AND find the Follow button
      try {
        const allButtons = await scope.locator('button, [role="button"]').all();
        logger.info(`Found ${allButtons.length} buttons/role buttons in profile scope`);

        const allButtonTexts = [];
        for (let i = 0; i < allButtons.length; i++) {
          const btn = allButtons[i];
          try {
            const text = await btn.textContent().catch(() => '');
            const trimmedText = text.trim();
            if (trimmedText && trimmedText.length < 50) {
              allButtonTexts.push(trimmedText);
            }

            // Check if it's a Follow button (not Following or Requested)
            if (!actionButtonFound && isFollowText(trimmedText) && !isFollowingText(trimmedText) && !isRequestedText(trimmedText)) {
              logger.info(`Found Follow button at index ${i} with text: "${trimmedText}"`);
              actionButton = btn;
              actionButtonFound = true;
              // Continue loop to collect all button texts for logging
            }
          } catch (e) {
            // Skip this button
          }
        }
        logger.info(`Button texts found: ${JSON.stringify(allButtonTexts)}`);

        if (!actionButtonFound) {
          logger.info(`Strategy 1 failed - no Follow button found among ${allButtons.length} buttons`);
        }
      } catch (e) {
        logger.warning(`Strategy 1 error: ${e.message}`);
      }

      // Strategy 2: Try locator with common Follow texts (including role="button" elements)
      if (!actionButtonFound) {
        try {
          for (const followText of FOLLOW_TEXTS.slice(0, 10)) { // Try first 10 common ones
            // Try both button and role="button" elements
            const buttonLocator = scope.locator(`button:has-text("${followText}"), [role="button"]:has-text("${followText}")`).first();
            const count = await buttonLocator.count().catch(() => 0);

            if (count > 0) {
              const text = await buttonLocator.textContent().catch(() => '');
              // Must check all three: isFollowText already excludes Following/Requested
              // internally, but we double-check here for safety
              if (isFollowText(text) && !isFollowingText(text) && !isRequestedText(text)) {
                logger.info(`Found Follow button using locator for "${followText}"`);
                actionButton = buttonLocator;
                actionButtonFound = true;
                break;
              }
            }
          }

          if (!actionButtonFound) {
            logger.info(`Strategy 2 failed - no Follow button found with text locators`);
          }
        } catch (e) {
          logger.warning(`Strategy 2 error: ${e.message}`);
        }
      }

      if (!actionButtonFound) {
        logger.info(`Follow button not found, checking if already following...`);

        // Check if already following or requested (multi-language support)
        let alreadyInState = false;
        let stateType = null;

        try {
          const allButtons = await scope.locator('button, [role="button"]').all();
          for (const btn of allButtons) {
            const text = await btn.textContent().catch(() => '');
            const trimmedText = text.trim();

            if (isFollowingText(trimmedText)) {
              alreadyInState = true;
              stateType = 'already_following';
              logger.info(`Found Following button with text: "${trimmedText}" - already following this user`);
              break;
            } else if (isRequestedText(trimmedText)) {
              alreadyInState = true;
              stateType = 'already_requested';
              logger.info(`Found Requested button with text: "${trimmedText}" - already sent follow request`);
              break;
            }
          }
        } catch (e) {
          logger.warning(`Could not check follow state: ${e.message}`);
        }

        if (alreadyInState) {
          const statusText = stateType === 'already_following' ? 'Already following' : 'Already requested';
          logger.info(`${username}: ${statusText}`);
          results.push({
            username,
            status: stateType,
            success: false,
            reason: statusText,
            timestamp: new Date().toISOString(),
            runDate: new Date().toISOString(),
            accountType,
          });
          alreadyFollowingCount++;
        } else {
          // Take screenshot for debugging
          try {
            const debugPath = `debug-${username}-${Date.now()}.png`;
            await page.screenshot({ path: debugPath });
            logger.info(`Saved debug screenshot to ${debugPath}`);
          } catch (e) {
            logger.warning(`Could not save screenshot: ${e.message}`);
          }
          remainingUsers.push(username);
          throw new Error('Follow button not found on profile');
        }
      } else {
        logger.info(`Clicking Follow button for ${username}...`);

        try {
          // Click Follow button
          await actionButton.click();
          await page.waitForTimeout(5000); // Wait longer for Instagram UI to update

          // Verify follow was successful by checking for "Following" or "Requested" (multi-language)
          let confirmFound = false;
          let wasFollowRequest = false;

          try {
            const allButtons = await scope.locator('button, [role="button"]').all();
            logger.info(`Found ${allButtons.length} buttons/role buttons after click, checking states...`);

            // Log all button texts for debugging
            const buttonTexts = [];
            for (const btn of allButtons) {
              const text = await btn.textContent().catch(() => '');
              const trimmedText = text.trim();
              if (trimmedText) buttonTexts.push(trimmedText);

              if (isFollowingText(trimmedText)) {
                confirmFound = true;
                logger.info(`Found Following button with text: "${trimmedText}" - follow confirmed`);
                break;
              } else if (isRequestedText(trimmedText)) {
                confirmFound = true;
                wasFollowRequest = true;
                logger.info(`Found Requested button with text: "${trimmedText}" - follow request sent (private account)`);
                break;
              }
            }

            if (!confirmFound) {
              logger.info(`Button texts found: ${buttonTexts.slice(0, 10).join(', ')}`);
              // Check if original Follow button is gone (might mean success)
              const followStillExists = buttonTexts.some(t => isFollowText(t) && !isFollowingText(t));
              if (!followStillExists) {
                logger.info(`Follow button no longer visible - assuming success`);
                confirmFound = true;
              } else {
                logger.warning(`Could not verify follow - Follow button still present`);
              }
            }
          } catch (e) {
            logger.warning(`Could not verify follow completion: ${e.message}`);
          }

          if (confirmFound) {
            const successStatus = wasFollowRequest ? 'requested' : 'followed';
            const successMessage = wasFollowRequest ? 'Follow request sent' : 'Successfully followed';
            logger.info(`${username}: ${successMessage}`);
            results.push({
              username,
              status: successStatus,
              success: true,
              reason: successMessage,
              timestamp: new Date().toISOString(),
              runDate: new Date().toISOString(),
              accountType,
            });
            if (wasFollowRequest) {
              requestedCount++;
            }
            followCount++;
          } else {
            remainingUsers.push(username);
            throw new Error('follow action did not complete - verification button not found');
          }
        } catch (clickError) {
          logger.error(`Error clicking Follow button: ${clickError.message}`);
          throw clickError;
        }
      }

      // Add delay between follows (with random variation). Always enforce a minimum
      // of 100ms to avoid burst-firing follows with zero delay when both params are 0.
      const randomDelay = (Math.random() - 0.5) * 2 * randomDelayVariation;
      const actualDelay = Math.max((delayBetweenFollows + randomDelay) * 1000, 100);
      logger.info(`Waiting ${Math.round(actualDelay / 1000)}s before next follow`);
      await page.waitForTimeout(actualDelay);

    } catch (error) {
      logger.error(`Error processing ${username}: ${error.message}`);

      // Check for rate limiting - match various phrasings Instagram/Playwright might use
      const errorLower = error.message.toLowerCase();
      const isRateLimited = errorLower.includes('rate') ||
        errorLower.includes('429') ||
        errorLower.includes('too many') ||
        errorLower.includes('throttle') ||
        errorLower.includes('try again later') ||
        errorLower.includes('action blocked');
      if (isRateLimited) {
        rateLimited = true;
        results.push({
          username,
          status: 'failed',
          success: false,
          reason: 'Rate limited',
          timestamp: new Date().toISOString(),
          runDate: new Date().toISOString(),
          accountType,
        });
        logger.warning('Rate limit detected, stopping actor');
        // Add remaining users to the list for next run (use loop index, not indexOf
        // which would return first occurrence if there are duplicate usernames)
        remainingUsers.push(...usersToProcessThisRun.slice(userIndex + 1));
        break;
      }

      results.push({
        username,
        status: 'failed',
        success: false,
        reason: error.message,
        timestamp: new Date().toISOString(),
        runDate: new Date().toISOString(),
        accountType,
      });
      failedCount++;
    }
  }

  // Close browser
  await browser.close();

  // Push to the billable default dataset ONLY for delivered actions, i.e. new
  // follows AND follow requests to private accounts (both have success === true).
  // Under Apify's pay-per-result pricing every dataset item is charged to the
  // user, so we avoid billing them for no-ops (already-following / failed) or
  // the summary. Those are still fully reported via logs and the key-value store.
  const successfulResults = results.filter((r) => r.success);
  for (const result of successfulResults) {
    await dataset.pushData(result);
  }
  logger.info(`Pushed ${successfulResults.length} follow(s)/request(s) to dataset (billable results)`);

  // Users from the input list this run did not get to, either because
  // maxFollowsPerRun was reached or because a rate limit stopped it early.
  const unprocessedUsers = [...remainingUsers, ...usersNotProcessed];

  // Build summary
  const summary = {
    type: 'summary',
    action: 'follow',
    totalProcessed: usersToProcessThisRun.length,
    successCount: followCount,
    requestedCount,
    alreadyFollowingCount,
    failedCount,
    unprocessedUsers: unprocessedUsers.length,
    rateLimited,
    timestamp: new Date().toISOString(),
  };

  // Store the full run report (all statuses + summary) in the key-value store so
  // users keep complete visibility without being charged per result for
  // non-successful entries.
  await keyValueStore.setValue('RUN_REPORT', { summary, results });

  logger.info('=== SUMMARY ===');
  logger.info(`Total processed: ${summary.totalProcessed}`);
  logger.info(`Successfully followed: ${followCount - requestedCount}`);
  logger.info(`Follow requests sent: ${requestedCount}`);
  logger.info(`Already following: ${alreadyFollowingCount}`);
  logger.info(`Failed: ${failedCount}`);
  logger.info(`Not processed this run: ${unprocessedUsers.length}`);
  if (rateLimited) {
    logger.warning('Rate limit detected - actor stopped');
  }

  logger.info('Instagram Auto Follow Actor finished');

  // Exit the actor
  await Actor.exit();
} catch (error) {
  // A fatal error (e.g. browser failed to launch) must FAIL the run, not exit
  // 0. Previously this called Actor.exit() which defaulted to success, so
  // crashes were misreported as "Succeeded".
  console.error('Fatal error:', error);
  await Actor.fail(`Fatal error: ${error?.message || error}`);
}
