import { toJpeg, toPng } from 'html-to-image';
import download from 'downloadjs';

export async function exportElementAsJpg(elementId: string, filename: string): Promise<boolean> {
  const node = document.getElementById(elementId);
  if (!node) {
    console.error(`Element #${elementId} not found`);
    return false;
  }

  // Capture the full desktop table layout at a fixed width, not the phone card
  // view, so the saved image is the same in portrait and landscape.
  node.classList.add('report-export');
  await new Promise(resolve => requestAnimationFrame(() => resolve(null)));

  try {
    // The copy html-to-image draws can come out a little taller than the page
    // (fonts are re-embedded), which used to cut off the last rows and the
    // footer. Give the image some spare room at the bottom.
    const height = node.scrollHeight + 48;
    const dataUrl = await toJpeg(node, {
      quality: 0.95,
      height,
      backgroundColor: '#ffffff',
      pixelRatio: 2,
      style: {
        borderRadius: '0px',
        boxShadow: 'none',
      }
    });

    const safeFilename = filename.endsWith('.jpg') ? filename : `${filename}.jpg`;
    download(dataUrl, safeFilename, 'image/jpeg');
    return true;
  } catch (error) {
    console.error('Error generating JPG image:', error);
    throw error;
  } finally {
    node.classList.remove('report-export');
  }
}

export async function exportElementAsPng(node: HTMLElement, filename: string): Promise<boolean> {
  try {
    const dataUrl = await toPng(node, {
      backgroundColor: '#ffffff',
      pixelRatio: 2,
      style: {
        borderRadius: '0px',
        boxShadow: 'none',
      }
    });

    const safeFilename = filename.endsWith('.png') ? filename : `${filename}.png`;
    download(dataUrl, safeFilename, 'image/png');
    return true;
  } catch (error) {
    console.error('Error generating PNG image:', error);
    throw error;
  }
}

export function printElement(): void {
  const originalTitle = document.title;
  window.print();
  document.title = originalTitle;
}
