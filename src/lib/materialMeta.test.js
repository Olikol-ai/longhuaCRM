import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  packMaterialDescription,
  publicMaterialDescription,
  resolveMaterialDisplayTitle,
  resolveMaterialFormTitle,
  unpackMaterialDescription,
  detectFileType,
  detectLinkType,
  isAudioMaterial,
  isCanvaMaterial,
  isExternalLinkMaterial,
  isInAppMediaMaterial,
  isLocallyHostedMaterial,
  isVideoMaterial,
  resolveMaterialTypeKey,
  classifyMaterialOpenUrl,
} from './materialMeta.js';

describe('materialMeta', () => {
  it('packs and unpacks description, notes and block', () => {
    const packed = packMaterialDescription({
      description: 'Для учеников',
      notes: 'Внутренняя заметка',
      blockName: 'Блок 1',
    });
    const unpacked = unpackMaterialDescription(packed);
    assert.equal(unpacked.description, 'Для учеников');
    assert.equal(unpacked.notes, 'Внутренняя заметка');
    assert.equal(unpacked.blockName, 'Блок 1');
    assert.equal(publicMaterialDescription(packed), 'Для учеников');
    assert.ok(!publicMaterialDescription(packed).includes('Внутренняя'));
  });

  it('resolves display title with fallbacks and never blanks when filename exists', () => {
    assert.equal(
      resolveMaterialDisplayTitle({ title: 'Учебник HSK 3.pdf' }),
      'Учебник HSK 3.pdf',
    );
    assert.equal(
      resolveMaterialDisplayTitle({
        title: '',
        original_filename: 'HSK 3 — учебные материалы.pdf',
      }),
      'HSK 3 — учебные материалы.pdf',
    );
    assert.equal(resolveMaterialDisplayTitle({}), 'Без названия');
    assert.equal(
      resolveMaterialDisplayTitle({
        title: '  ',
        name: 'Аудио урок',
      }),
      'Аудио урок',
    );
  });

  it('resolves form title without placeholder so edit field can be prefilled', () => {
    assert.equal(
      resolveMaterialFormTitle({ title: 'Грамматика HSK 3' }),
      'Грамматика HSK 3',
    );
    assert.equal(
      resolveMaterialFormTitle({
        title: '',
        original_filename: 'lesson-audio.mp3',
      }),
      'lesson-audio.mp3',
    );
    assert.equal(resolveMaterialFormTitle({}), '');
    assert.equal(resolveMaterialFormTitle(null), '');
  });

  it('detects file and link types', () => {
    assert.equal(detectFileType('lesson.pdf'), 'pdf');
    assert.equal(detectFileType('slides.pptx'), 'pptx');
    assert.equal(detectFileType('lesson.mp3'), 'audio');
    assert.equal(detectLinkType('https://youtu.be/abc'), 'link');
    assert.equal(detectLinkType('https://cdn.example.com/lesson.mp3'), 'link');
    assert.equal(detectLinkType('https://www.dropbox.com/s/abc/audio.mp3?dl=0'), 'link');
    assert.equal(detectLinkType('https://drive.google.com/file/d/abc/view'), 'link');
    assert.equal(detectLinkType('https://example.com/x'), 'link');
    assert.equal(detectLinkType('https://www.canva.com/design/DAGabc/view'), 'canva');
    assert.equal(
      detectLinkType('https://docs.google.com/presentation/d/abc/edit'),
      'link',
    );
  });

  it('detects audio materials for in-app preview (teacher grant path)', () => {
    assert.equal(
      isAudioMaterial({
        id: 'a1',
        title: '01-1 диалог №1',
        file_type: 'audio',
        mime_type: 'audio/mpeg',
        file_url: '/uploads/materials/x.mp3',
      }),
      true,
    );
    assert.equal(
      isInAppMediaMaterial({
        id: 'a1',
        file_type: 'audio',
        mime_type: 'audio/mpeg',
      }),
      true,
    );
    // Offline scrub keeps type fields; open URL is omitted on purpose.
    assert.equal(
      isAudioMaterial({
        id: 'a1',
        title: '01-1 диалог №1',
        file_type: 'audio',
        mime_type: 'audio/mpeg',
      }),
      true,
    );
    assert.equal(
      isAudioMaterial({
        id: 'broken',
        name: '01-1 диалог №1',
      }),
      false,
    );
  });

  it('does not treat an explicit Ссылка as in-app audio even when the URL ends with .mp3', () => {
    const externalMp3 = {
      id: 'link-mp3',
      file_type: 'link',
      file_url: 'https://files.example.com/lessons/01-5.mp3',
    };
    const dropbox = {
      id: 'link-dropbox',
      file_type: 'link',
      file_url: 'https://www.dropbox.com/s/abc/dialog.mp3?dl=0',
    };
    const drive = {
      id: 'link-drive',
      file_type: 'link',
      file_url: 'https://drive.google.com/file/d/abc123/view',
    };
    const yandex = {
      id: 'link-yandex',
      file_type: 'link',
      file_url:
        'https://disk.yandex.ru/d/JjT0t3W_KVLFvA/Audio%20SB/01-05%20audio.mp3',
    };
    for (const row of [externalMp3, dropbox, drive, yandex]) {
      assert.equal(detectLinkType(row.file_url), 'link');
      assert.equal(isExternalLinkMaterial(row), true);
      assert.equal(isLocallyHostedMaterial(row), false);
      assert.equal(isAudioMaterial(row), false);
      assert.equal(isVideoMaterial(row), false);
      assert.equal(isInAppMediaMaterial(row), false);
      assert.equal(classifyMaterialOpenUrl(row.file_url).kind, 'external-http');
      assert.equal(classifyMaterialOpenUrl(row.file_url).openUrl, row.file_url);
      assert.equal(resolveMaterialTypeKey(row), 'link');
    }
  });

  it('keeps uploaded MP3 in the in-app player and uploaded PDF as a document', () => {
    const uploadedMp3 = {
      id: 'up-audio',
      file_type: 'audio',
      mime_type: 'audio/mpeg',
      file_url: '/uploads/materials/lesson.mp3',
      original_filename: 'lesson.mp3',
    };
    const uploadedPdf = {
      id: 'up-pdf',
      file_type: 'pdf',
      mime_type: 'application/pdf',
      file_url: '/uploads/materials/workbook.pdf',
      original_filename: 'workbook.pdf',
    };
    assert.equal(isLocallyHostedMaterial(uploadedMp3), true);
    assert.equal(isAudioMaterial(uploadedMp3), true);
    assert.equal(isInAppMediaMaterial(uploadedMp3), true);
    assert.equal(isExternalLinkMaterial(uploadedMp3), false);
    assert.equal(classifyMaterialOpenUrl(uploadedMp3.file_url).kind, 'local-upload');

    assert.equal(isLocallyHostedMaterial(uploadedPdf), true);
    assert.equal(isAudioMaterial(uploadedPdf), false);
    assert.equal(isInAppMediaMaterial(uploadedPdf), false);
    assert.equal(resolveMaterialTypeKey(uploadedPdf), 'pdf');
  });

  it('opens a legacy YouTube row stored as video in a new tab without rewriting the DB type', () => {
    const youtube = {
      id: 'legacy-yt',
      file_type: 'video',
      file_url: 'https://www.youtube.com/watch?v=ID7rtbENRkM',
    };
    assert.equal(youtube.file_type, 'video');
    assert.equal(isExternalLinkMaterial(youtube), true);
    assert.equal(isInAppMediaMaterial(youtube), false);
    assert.equal(classifyMaterialOpenUrl(youtube.file_url).kind, 'external-http');
  });

  it('opens a legacy external URL stored as audio in a new tab without reclassifying it', () => {
    const legacy = {
      id: 'legacy-audio-url',
      file_type: 'audio',
      file_url: 'https://www.dropbox.com/s/old/clip.mp3?dl=1',
    };
    assert.equal(legacy.file_type, 'audio');
    assert.equal(isExternalLinkMaterial(legacy), true);
    assert.equal(isInAppMediaMaterial(legacy), false);
    assert.equal(classifyMaterialOpenUrl(legacy.file_url).kind, 'external-http');
  });

  it('treats Canva as an external link even when stored as pptx', () => {
    const canva = {
      id: 'mat-1',
      file_type: 'pptx',
      file_url: 'https://www.canva.com/design/DAGabc/view',
    };
    assert.equal(isCanvaMaterial(canva), true);
    assert.equal(isExternalLinkMaterial(canva), true);
    assert.equal(resolveMaterialTypeKey(canva), 'canva');
    assert.equal(classifyMaterialOpenUrl(canva.file_url).kind, 'external-canva');
    assert.equal(
      classifyMaterialOpenUrl(canva.file_url).openUrl,
      canva.file_url,
    );
  });
});
