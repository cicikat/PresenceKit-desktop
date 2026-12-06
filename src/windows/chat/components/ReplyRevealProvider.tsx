import { createContext, useState, type ReactNode } from 'react';
import { ReplyRevealQueue } from '../replyRevealQueue';

export const ReplyRevealContext = createContext<ReplyRevealQueue | null>(null);
export function ReplyRevealProvider({ children }: { children: ReactNode }) {
  const [queue] = useState(() => new ReplyRevealQueue());
  return <ReplyRevealContext.Provider value={queue}>{children}</ReplyRevealContext.Provider>;
}