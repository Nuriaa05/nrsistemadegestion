import { createContext } from "react";

export const OnlineAccessContext = createContext<{
  logout: () => Promise<void>;
  loggingOut: boolean;
} | null>(null);
