import { UPLOAD_ALLOWED_EXTS, type UploadAttachment } from '../../shared/api/backend';

export interface DraftAttachment extends UploadAttachment {
  id: string;
  filename: string;
  preview?: string;
}

export function attachmentKind(filename: string): 'image' | 'document' | null {
  if (/\.(png|jpe?g|gif|webp)$/i.test(filename)) return 'image';
  if (UPLOAD_ALLOWED_EXTS.some(ext => filename.toLowerCase().endsWith(ext))) return 'document';
  return null;
}

export function mergeAttachments(current: DraftAttachment[], added: DraftAttachment[]): DraftAttachment[] {
  const next = [...current, ...added];
  if (next.some(item => !attachmentKind(item.filename))) throw new Error('chat.attachments.unsupported');
  if (next.length > 10) throw new Error('chat.attachments.countLimit');
  if (next.length > 1 && next.some(item => attachmentKind(item.filename) === 'document')) {
    throw new Error('chat.attachments.singleDocument');
  }
  return next;
}

export async function fileToDraft(file: File): Promise<DraftAttachment> {
  // Clipboard providers can supply a bare name even for a typed image.
  const extensions: Record<string, string> = {
    'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif',
  };
  const ext = extensions[file.type.toLowerCase()];
  const filename = !file.name.includes('.') && ext ? (file.name || 'image') + '.' + ext : file.name;
  const kind = attachmentKind(filename);
  if (!kind) throw new Error('chat.attachments.unsupported');
  if (file.size > (kind === 'image' ? 10 : 5) * 1024 * 1024) throw new Error('chat.attachments.sizeLimit');
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('chat.attachments.readFailed'));
    reader.readAsDataURL(file);
  });
  return { id: crypto.randomUUID(), filename, dataB64: dataUrl.split(',')[1], preview: kind === 'image' ? dataUrl : undefined };
}
