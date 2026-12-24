/**
 * Creates new documents from Reda's templates and those of the user.
 *
 * The interface only names a template and sends the title and the author. The place is chosen
 * in the system's own dialog, so the interface cannot write in any other folder.
 */

import path from 'node:path';
import { app, dialog, shell, type BrowserWindow } from 'electron';
import {
  addTemplate,
  createDocument,
  listTemplates,
  ProjectFileError,
  type TemplateSource,
} from '@reda/core';
import type { NewDocument, NewDocumentOptions, Template } from '../shared/api.ts';
import article from '../templates/article/main.tex?raw';
import blank from '../templates/blank/main.tex?raw';
import labReport from '../templates/lab-report/main.tex?raw';
import letter from '../templates/letter/main.tex?raw';
import report from '../templates/report/main.tex?raw';
import resume from '../templates/resume/main.tex?raw';
import { readSettings, updateSettings } from './settings.ts';

/** The built-in templates. Each id is also the folder that holds its picture. */
const BUILT_IN = [
  { id: 'blank', name: 'Blank', description: 'An empty page to type on', text: blank },
  { id: 'report', name: 'Report', description: 'Title page, contents and chapters', text: report },
  {
    id: 'lab-report',
    name: 'Lab report',
    description: 'Objective, theory, procedure and results',
    text: labReport,
  },
  { id: 'article', name: 'Article', description: 'Two columns with an abstract', text: article },
  { id: 'letter', name: 'Letter', description: 'Addresses, greeting and signature', text: letter },
  { id: 'resume', name: 'Résumé', description: 'One page with your experience', text: resume },
];

/** Marks the id of a template of the user, so that it never equals a built-in one. */
const OWN = 'own:';

const templatesFolder = () => path.join(app.getPath('userData'), 'templates');

const describeOwn = (name: string): Template => ({
  id: OWN + name,
  name,
  description: '',
  isOwn: true,
});

/** Returns the folder that gets the new documents. */
async function location(): Promise<string> {
  return (await readSettings()).newDocumentsFolder ?? app.getPath('documents');
}

/** Returns what the window for a new document shows. */
export async function newDocumentOptions(): Promise<NewDocumentOptions> {
  const builtIn = BUILT_IN.map(({ id, name, description }) => ({
    id,
    name,
    description,
    isOwn: false,
  }));
  const own = (await listTemplates(templatesFolder())).map(describeOwn);
  const { author } = await readSettings();
  return { templates: [...builtIn, ...own], location: await location(), author };
}

/** Lets the user choose where new documents go, and remembers it. */
export async function chooseLocation(window: BrowserWindow): Promise<string | null> {
  const choice = await dialog.showOpenDialog(window, {
    title: 'Where should new documents go?',
    defaultPath: await location(),
    properties: ['openDirectory', 'createDirectory'],
  });
  const folder = choice.filePaths[0];
  if (choice.canceled || !folder) return null;
  await updateSettings(() => ({ newDocumentsFolder: folder }));
  return folder;
}

/** Finds a template of the user. The name must be in the list, so it cannot be any path. */
async function ownFolder(id: string): Promise<string> {
  const name = id.startsWith(OWN) ? id.slice(OWN.length) : null;
  if (name === null || !(await listTemplates(templatesFolder())).includes(name)) {
    throw new ProjectFileError('This template does not exist anymore.');
  }
  return path.join(templatesFolder(), name);
}

/** Creates a document and returns the full path of its folder. */
export async function makeDocument({ template, title, author }: NewDocument): Promise<string> {
  const builtIn = BUILT_IN.find(({ id }) => id === template);
  const source: TemplateSource = builtIn
    ? { text: builtIn.text }
    : { folder: await ownFolder(template) };
  const folder = await createDocument(await location(), source, { title, author });
  await updateSettings(() => ({ author: author.trim() }));
  return folder;
}

/** Lets the user choose the folder of a document to keep as a template. */
export async function addOwnTemplate(window: BrowserWindow): Promise<Template | null> {
  const choice = await dialog.showOpenDialog(window, {
    title: 'Choose the folder of a document to use as a template',
    properties: ['openDirectory'],
  });
  const folder = choice.filePaths[0];
  if (choice.canceled || !folder) return null;
  return describeOwn(await addTemplate(templatesFolder(), folder));
}

/** Moves a template of the user to the recycle bin, where it can be found again. */
export async function removeOwnTemplate(id: string): Promise<void> {
  await shell.trashItem(await ownFolder(id));
}
