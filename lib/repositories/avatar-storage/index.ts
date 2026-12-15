import { LocalAvatarStorageRepository } from "./LocalAvatarStorageRepository";
import type { AvatarStorageRepository } from "./AvatarStorageRepository";

export type { AvatarStorageRepository } from "./AvatarStorageRepository";
export { contentTypeToExtension } from "./contentTypeToExtension";

// Uploaded avatars are stored on the application host and served through
// the same-origin /storage/ route.
export const avatarStorageRepository: AvatarStorageRepository =
  new LocalAvatarStorageRepository();
