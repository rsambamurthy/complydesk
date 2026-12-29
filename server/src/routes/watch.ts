/** MCA Watch for Integrata (platform admins): the list, one item, adding, reading, applying or dismissing proposals. */
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { h, audit, HttpError } from '../lib/core.js';
import { requirePlatformAdmin } from '../auth/session.js';
import { parse } from '../lib/parse.js';
import { storage } from '../lib/storage.js';
import { addManual, analyse, applyProposal, attachDocument, checkSources, dismissProposal, documentOf, getItem, listItems, manualInput, setStatus, watchOverview } from '../services/watch.js';

export const watchRouter = Router();
watchRouter.use(requirePlatformAdmin);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
const by = (req: any) => req.staff!.user.email as string;

watchRouter.get('/', h(async (req, res) => res.json({ ...watchOverview(), items: await listItems(typeof req.query.status === 'string' ? req.query.status : undefined) })));
watchRouter.get('/:id', h(async (req, res) => res.json(await getItem(req.params.id))));
watchRouter.get('/:id/document', h(async (req, res) => {
  const d = await documentOf(req.params.id);
  const got = await (await storage()).get(d.key, { fileName: d.fileName, contentType: 'application/pdf' });
  if ('url' in got) return res.redirect(got.url);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(d.fileName)}"`);
  got.stream.pipe(res);
}));
watchRouter.post('/', upload.single('file'), h(async (req, res) => {
  const out = await addManual(by(req), parse(manualInput, req.body), req.file ? { buffer: req.file.buffer, mimetype: req.file.mimetype } : undefined);
  await audit(req, 'watch.add', 'watch_item', out.id, { title: out.title, url: out.url });
  res.status(201).json(out);
}));
watchRouter.post('/check', h(async (req, res) => {
  const out = await checkSources();
  await audit(req, 'watch.check', 'watch_item', null, out);
  res.json(out);
}));
watchRouter.post('/:id/document', upload.single('file'), h(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Attach the document (PDF)');
  res.json(await attachDocument(req.params.id, { buffer: req.file.buffer, mimetype: req.file.mimetype }));
}));
watchRouter.post('/:id/read', h(async (req, res) => {
  const out = await analyse(req.params.id);
  await audit(req, 'watch.read', 'watch_item', out.id, { model: out.model, proposals: out.proposals.length });
  res.json(out);
}));
const idx = z.object({ index: z.coerce.number().int().min(0).max(100), note: z.string().trim().max(1000).nullish() });
watchRouter.post('/:id/apply', h(async (req, res) => {
  const { index } = parse(idx, req.body);
  const out = await applyProposal(req.params.id, index, by(req));
  await audit(req, 'watch.apply', 'watch_item', out.id, { index, proposal: out.proposals[index]?.kind, ref: out.proposals[index]?.action?.ref });
  res.json(out);
}));
watchRouter.post('/:id/dismiss', h(async (req, res) => {
  const { index, note } = parse(idx, req.body);
  const out = await dismissProposal(req.params.id, index, by(req), note);
  await audit(req, 'watch.dismiss', 'watch_item', out.id, { index, note });
  res.json(out);
}));
watchRouter.post('/:id/status', h(async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['IGNORED', 'READY']) }), req.body);
  const out = await setStatus(req.params.id, status, by(req));
  await audit(req, `watch.${status === 'IGNORED' ? 'ignore' : 'reopen'}`, 'watch_item', out.id, {});
  res.json(out);
}));
