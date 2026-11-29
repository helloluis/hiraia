const assert = require('node:assert/strict');

// Called only after the harness has disabled networking and opened the saved
// reader. The source is the same local, hash-checked published/synthetic copy.
async function checkReader(page, reader, source, kind, options = {}) {
  await reader.getByRole('button', { name: kind === 'plan' ? 'Lesson plans' : kind === 'guide' ? 'Teacher guide' : 'Slides', exact: true }).click();
  await page.evaluate(() => document.fonts.ready);
  const result = { kind, days: 0, paragraphs: 0, slides: 0, notes: 0, decodedImages: 0 };
  if (kind === 'plan') {
    for (let n = 0; n < source.days.length; n++) {
      await reader.getByRole('navigation', { name: 'Choose a day', exact: true }).getByRole('button').nth(n).click();
      await reader.getByRole('heading', { name: source.days[n].title, exact: true }).waitFor();
      assert.ok((await reader.textContent()).includes(source.days[n].objective));
      result.days++;
    }
  } else if (kind === 'guide') {
    const disclosures = reader.locator('details');
    for (let n = 0; n < await disclosures.count(); n++) {
      const item = disclosures.nth(n);
      if (!await item.evaluate(e => e.open)) await item.locator('summary').click();
    }
    const text = await reader.textContent();
    for (const section of source.guide.background) for (const paragraph of section.paragraphs) {
      assert.ok(text.includes(paragraph), 'Saved guide must retain its original explanatory text'); result.paragraphs++;
    }
  } else {
    await reader.locator('[data-slide-id]').first().click();
    const notes = page.locator('dialog[open]'); await notes.waitFor();
    await notes.getByRole('button', { name: 'Teacher notes', exact: true }).click();
    assert.ok((await notes.locator('[data-notes]').textContent()).includes(source.slides[0].notes)); result.notes++;
    await notes.getByRole('button', { name: 'Close', exact: true }).click();
    await reader.getByRole('button', { name: 'Present saved slides', exact: true }).click();
    const dialog = page.locator('dialog[open]'); await dialog.waitFor();
    for (let n = 0; n < source.slides.length; n++) {
      const slide = dialog.locator('[data-slide-id]');
      await page.waitForFunction(id => document.querySelector('dialog[open] [data-slide-id]')?.getAttribute('data-slide-id') === id, source.slides[n].id);
      const images = await slide.locator('img').evaluateAll(async images => {
        for (const image of images) await image.decode();
        return images.map(image => ({ width: image.naturalWidth, height: image.naturalHeight, url: image.currentSrc }));
      });
      assert.ok(images.every(image => image.width > 0 && image.height > 0 && image.url.startsWith('blob:')));
      result.decodedImages += images.length; result.slides++;
      if (n + 1 < source.slides.length) await page.keyboard.press('ArrowRight');
    }
    await page.keyboard.press('Home');
    await page.waitForFunction(id => document.querySelector('dialog[open] [data-slide-id]')?.getAttribute('data-slide-id') === id, source.slides[0].id);
    // The ordinary case can wait for macOS's actual native entry event. The two
    // rapid cases below deliberately do not wait for DOM/native entry to finish.
    if (options.beforeOrdinaryExit) result.nativeEntry = await options.beforeOrdinaryExit();
    await page.keyboard.press('Escape');
    // Entry/exit may cross a native fullscreen transition. Do not force the next
    // click past a modal or hidden fullscreen stage; prove the reader is usable.
    await page.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector('dialog[open]'),{},{timeout:10000});
    const restoredControls = async () => {
      await reader.getByRole('button', { name: 'Lesson plans', exact: true }).click();
      await reader.getByRole('navigation', { name: 'Choose a day', exact: true }).waitFor();
      await reader.getByRole('button', { name: 'Slides', exact: true }).click();
      await reader.getByRole('button', { name: 'Present saved slides', exact: true }).waitFor();
    };
    await restoredControls();
    for (let rapid = 0; rapid < 2; rapid++) {
      await reader.getByRole('button', { name: 'Present saved slides', exact: true }).click();
      await page.keyboard.press('Escape');
      await page.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector('dialog[open]'),{},{timeout:10000});
      await restoredControls(); // Real, unforced clicks must take effect again.
    }
    result.presenterExit={fullscreen:false,openDialogs:0,rapidReopens:2,tappableReaderControls:true};
  }
  return result;
}
module.exports = { checkReader };
