import puppeteer from 'puppeteer-core';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const svgContent = fs.readFileSync(path.join(process.cwd(), 'public/tahaluf-logo.svg'), 'utf8');

async function generateAssets() {
  console.log('Launching Chrome to generate branded Tahaluf assets...');
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  const page = await browser.newPage();

  // 1. Generate OpenGraph Image (1200 x 630)
  await page.setViewport({ width: 1200, height: 630, deviceScaleFactor: 2 });
  const ogHtml = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800;900&display=swap" rel="stylesheet">
        <style>
          * { margin: 0; padding: 0; box-sizing: border-box; }
          body {
            width: 1200px;
            height: 630px;
            background: radial-gradient(circle at 50% 25%, #0f3057 0%, #06192c 60%, #030e1a 100%);
            font-family: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
            color: #ffffff;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            position: relative;
            overflow: hidden;
          }
          /* Subtle ambient grid pattern */
          .grid-bg {
            position: absolute;
            inset: 0;
            background-image: 
              linear-gradient(rgba(206, 220, 40, 0.04) 1px, transparent 1px),
              linear-gradient(90deg, rgba(206, 220, 40, 0.04) 1px, transparent 1px);
            background-size: 40px 40px;
            mask-image: radial-gradient(ellipse at center, rgba(0,0,0,0.85) 0%, transparent 75%);
          }
          /* Ambient glowing orbs */
          .glow-orb-cyan {
            position: absolute;
            width: 600px;
            height: 350px;
            top: 20%;
            left: 25%;
            background: radial-gradient(ellipse, rgba(20, 166, 217, 0.18) 0%, transparent 65%);
            filter: blur(50px);
            pointer-events: none;
          }
          .glow-orb-lime {
            position: absolute;
            width: 450px;
            height: 250px;
            top: 35%;
            left: 32%;
            background: radial-gradient(ellipse, rgba(206, 220, 40, 0.12) 0%, transparent 60%);
            filter: blur(45px);
            pointer-events: none;
          }
          /* Card Container */
          .card {
            position: relative;
            z-index: 10;
            display: flex;
            flex-direction: column;
            align-items: center;
            text-align: center;
            padding: 50px 70px;
            background: rgba(10, 36, 66, 0.65);
            border: 1px solid rgba(206, 220, 40, 0.35);
            border-radius: 28px;
            box-shadow: 0 25px 60px -15px rgba(0, 0, 0, 0.8), 0 0 40px rgba(206, 220, 40, 0.12);
            backdrop-filter: blur(16px);
            max-width: 980px;
          }
          /* Logo Container */
          .logo-box {
            display: flex;
            align-items: center;
            justify-content: center;
            margin-bottom: 24px;
            transform: scale(1.45);
            transform-origin: center;
            filter: drop-shadow(0 4px 12px rgba(0,0,0,0.6));
          }
          .logo-box svg {
            width: 160px;
            height: auto;
          }
          /* Badge */
          .tag {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            padding: 7px 18px;
            background: rgba(206, 220, 40, 0.12);
            border: 1px solid rgba(206, 220, 40, 0.4);
            border-radius: 9999px;
            color: #cedc28;
            font-size: 13px;
            font-weight: 800;
            letter-spacing: 0.18em;
            text-transform: uppercase;
            margin-bottom: 16px;
          }
          .tag-dot {
            width: 8px;
            height: 8px;
            border-radius: 50%;
            background: #cedc28;
            box-shadow: 0 0 10px #cedc28;
          }
          /* Title & Subtitle */
          h1 {
            font-size: 38px;
            font-weight: 900;
            letter-spacing: -0.02em;
            color: #ffffff;
            margin-bottom: 10px;
            text-shadow: 0 2px 10px rgba(0,0,0,0.5);
          }
          p.subtitle {
            font-size: 19px;
            font-weight: 500;
            color: #94a3b8;
            margin-bottom: 28px;
            max-width: 650px;
            line-height: 1.4;
          }
          /* Pills row */
          .pills {
            display: flex;
            gap: 12px;
          }
          .pill {
            padding: 8px 18px;
            background: rgba(15, 30, 49, 0.85);
            border: 1px solid rgba(255, 255, 255, 0.12);
            border-radius: 12px;
            font-size: 13px;
            font-weight: 600;
            color: #cbd5e1;
            display: flex;
            align-items: center;
            gap: 6px;
          }
          .pill-icon {
            color: #14a6d9;
          }
          /* Footer branding */
          .footer-url {
            position: absolute;
            bottom: 22px;
            font-size: 13px;
            font-weight: 600;
            letter-spacing: 0.05em;
            color: #64748b;
          }
        </style>
      </head>
      <body>
        <div class="grid-bg"></div>
        <div class="glow-orb-cyan"></div>
        <div class="glow-orb-lime"></div>
        <div class="card">
          <div class="logo-box">
            ${svgContent}
          </div>
          <div class="tag">
            <span class="tag-dot"></span>
            Performance Dashboard
          </div>
          <h1>Tahaluf Executive Performance Platform</h1>
          <p class="subtitle">Live multi-event portfolio analytics, cross-channel spend efficiency, and executive intelligence.</p>
          <div class="pills">
            <div class="pill"><span class="pill-icon">⚡</span> Real-time Event Tracking</div>
            <div class="pill"><span class="pill-icon">📊</span> Multi-Event Intelligence</div>
            <div class="pill"><span class="pill-icon">🎯</span> Conversion & ROI Analytics</div>
          </div>
        </div>
        <div class="footer-url">tahalufdashboard.vercel.app</div>
      </body>
    </html>
  `;

  await page.setContent(ogHtml, { waitUntil: 'networkidle0' });
  const ogBuffer = await page.screenshot({ type: 'png' });
  fs.writeFileSync(path.join(process.cwd(), 'public/og-image.png'), ogBuffer);
  console.log('✅ Generated public/og-image.png (1200x630, 2x DPR)');

  // 2. Generate Apple Touch Icon / App Icon (512 x 512)
  await page.setViewport({ width: 512, height: 512, deviceScaleFactor: 1 });
  const iconHtml = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <style>
          * { margin: 0; padding: 0; box-sizing: border-box; }
          body {
            width: 512px;
            height: 512px;
            background: linear-gradient(135deg, #071727 0%, #0a2442 50%, #04121e 100%);
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            position: relative;
            overflow: hidden;
            border-radius: 0; /* Standard icon, OS applies mask if needed */
          }
          .glow {
            position: absolute;
            width: 360px;
            height: 360px;
            background: radial-gradient(circle, rgba(206, 220, 40, 0.15) 0%, rgba(20, 166, 217, 0.12) 40%, transparent 70%);
            filter: blur(30px);
          }
          .border-ring {
            position: absolute;
            inset: 16px;
            border: 2px solid rgba(206, 220, 40, 0.25);
            border-radius: 96px;
          }
          .logo-wrap {
            position: relative;
            z-index: 5;
            width: 320px;
            display: flex;
            align-items: center;
            justify-content: center;
            filter: drop-shadow(0 8px 24px rgba(0, 0, 0, 0.7));
          }
          .logo-wrap svg {
            width: 100%;
            height: auto;
          }
          .badge {
            position: relative;
            z-index: 5;
            margin-top: 26px;
            color: #cedc28;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 18px;
            font-weight: 800;
            letter-spacing: 0.22em;
            text-transform: uppercase;
          }
        </style>
      </head>
      <body>
        <div class="glow"></div>
        <div class="border-ring"></div>
        <div class="logo-wrap">
          ${svgContent}
        </div>
        <div class="badge">Performance</div>
      </body>
    </html>
  `;

  await page.setContent(iconHtml, { waitUntil: 'load' });
  const iconBuffer = await page.screenshot({ type: 'png' });
  fs.writeFileSync(path.join(process.cwd(), 'public/apple-touch-icon.png'), iconBuffer);
  fs.writeFileSync(path.join(process.cwd(), 'public/logo-new.png'), iconBuffer);
  fs.writeFileSync(path.join(process.cwd(), 'public/logo.png'), iconBuffer);
  console.log('✅ Generated public/apple-touch-icon.png (512x512)');
  console.log('✅ Replaced public/logo-new.png and public/logo.png with authentic Tahaluf icons!');

  await browser.close();
  console.log('🎉 All brand assets generated successfully!');
}

generateAssets().catch(err => {
  console.error('Error generating assets:', err);
  process.exit(1);
});
