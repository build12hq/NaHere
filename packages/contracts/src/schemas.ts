import { z } from 'zod';

export const coordinate = z.strictObject({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
const label = z.string().trim().min(1).max(120);
const notes = z.string().trim().max(1000).nullable();
export const uuid = z.uuid();
export const mode = z.enum(['DRIVE', 'WALK', 'BICYCLE', 'TWO_WHEELER']);
const role = z.enum(['USER', 'RIDER']);
const email = z.string().trim().toLowerCase().email().max(254);
const password = z.string().min(12).max(128);
export const handle = z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,32}$/);
export const login = z.strictObject({email, password});
export const register = login.extend({handle, displayName: label, role: role.default('USER')});
export const profile = z.strictObject({displayName: label.optional(), role: role.optional()});
export const entrance = coordinate.extend({
  label,
  notes: notes.optional(),
  accuracy: z.number().min(0).max(10000).nullable().optional(),
});
export const landmark = z.strictObject({
  label, notes: notes.optional(), coordinate: coordinate.nullable().optional(),
  position: z.number().int().min(0).max(10000).optional(),
});
export const postcode = z.string().regex(/^\d{6}$/);
const addressFields = z.strictObject({
  label,
  building: coordinate,
  addressText: z.string().trim().min(1).max(300),
  accessNotes: notes.optional(),
  postalCode: z.union([postcode, z.literal(''), z.null()]).optional(),
  confirmPostalLookup: z.boolean().optional(),
  visibility: z.enum(['PRIVATE', 'PUBLIC']).optional(),
});
export const createAddress = addressFields.extend({
  primaryEntrance: entrance,
  landmarks: z.array(landmark).max(30).optional(),
});
export const editAddress = addressFields.partial().extend({version: z.number().int().positive()});
const hours = z.number().int().min(1).max(168);
export const createLink = z.strictObject({expiresInHours: hours.default(24)});
export const directShare = z.strictObject({recipientHandle: handle, expiresInHours: hours.optional()});
export const paging = z.strictObject({
  cursor: uuid.optional(),
  limit: z.string().regex(/^\d{1,3}$/).transform(Number).pipe(z.number().int().min(1).max(100)).optional(),
});
export const tracePoint = coordinate.extend({
  timestamp: z.iso.datetime(),
  accuracy: z.number().min(0).max(10000),
});
export const trace = z.strictObject({entranceId: uuid, mode, points: z.array(tracePoint).min(2).max(2000)});
export const traceEdit = trace.extend({version: z.number().int().positive()});
export const tracePublish = z.strictObject({version: z.number().int().positive()});
export const navigation = z.strictObject({origin: coordinate, mode, entranceId: uuid.optional()});
export const report = z.strictObject({
  category: z.enum(['WRONG_PIN','CLOSED_GATE','UNSAFE_ROUTE','ABUSE']),
  details: z.string().trim().min(1).max(1000),
});
export const reportStatus = z.strictObject({status: z.enum(['RESOLVED','DISMISSED','OPEN'])});
export const addressStatus = z.strictObject({status: z.enum(['HIDDEN','ACTIVE'])});
export const upload = z.strictObject({
  contentType: z.enum(['image/jpeg','image/png','image/webp']),
  bytes: z.number().int().min(1).max(5 * 1024 * 1024),
  entranceId: uuid.optional(),
  landmarkId: uuid.optional(),
}).refine(value => Boolean(value.entranceId) !== Boolean(value.landmarkId), 'Select one photo subject');
