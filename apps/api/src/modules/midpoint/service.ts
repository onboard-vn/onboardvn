import {
  MIDPOINT_CANDIDATE_LIMIT,
  MIDPOINT_MIN_ORIGINS,
  distanceKm,
  rankMidpointCafes,
  roundKm,
  type Area,
  type HostOriginInput,
  type MidpointCandidateDto,
  type MidpointDto,
  type MidpointPersonDto,
  type OriginSource,
} from '@onboard/shared';
import { ApiError } from '../../lib/errors.js';
import * as eventsRepo from '../events/repo.js';
import type { MeetupRow } from '../events/repo.js';
import { batchRelationsFor, canViewMeetup, maskUser } from '../events/service.js';
import * as repo from './repo.js';

const MAX_GUESTS = 30;
const ACTIVE_STATUSES = new Set(['going', 'maybe']);

interface MidpointAccess {
  meetup: MeetupRow;
  memberIds: string[];
  canManage: boolean;
  open: boolean;
}

async function requireAccess(meetupId: string, userId: string): Promise<MidpointAccess> {
  const meetup = await eventsRepo.findMeetupById(meetupId);
  if (!meetup || !(await canViewMeetup(meetup, userId))) {
    throw new ApiError('NOT_FOUND', 404, 'Không tìm thấy Kèo');
  }

  const participants = await eventsRepo.listParticipants(meetupId);
  const canManage = meetup.createdBy === userId;
  const memberIds = participants.filter((p) => ACTIVE_STATUSES.has(p.status)).map((p) => p.userId);
  const creatorAnswered = participants.some((p) => p.userId === meetup.createdBy);
  if (!creatorAnswered) memberIds.unshift(meetup.createdBy);

  if (!canManage && !memberIds.includes(userId)) {
    throw new ApiError('FORBIDDEN', 403, 'Hãy tham gia Kèo để cùng chọn quán');
  }
  return {
    meetup,
    memberIds,
    canManage,
    open: meetup.status === 'scheduled' && repo.meetupEndsAt(meetup) > new Date(),
  };
}

async function requireOpen(meetupId: string, userId: string): Promise<MidpointAccess> {
  const access = await requireAccess(meetupId, userId);
  if (!access.open) throw new ApiError('CONFLICT', 409, 'Kèo đã kết thúc hoặc bị hủy');
  return access;
}

async function requireManager(meetupId: string, userId: string): Promise<MidpointAccess> {
  const access = await requireOpen(meetupId, userId);
  if (!access.canManage) {
    throw new ApiError('FORBIDDEN', 403, 'Chỉ người tạo Kèo mới nhập vị trí giúp người khác');
  }
  return access;
}

function requireMember(access: MidpointAccess, userId: string): void {
  if (!access.memberIds.includes(userId)) {
    throw new ApiError('FORBIDDEN', 403, 'Hãy tham gia Kèo để cùng chọn quán');
  }
}

export async function getMidpointService(meetupId: string, viewerId: string): Promise<MidpointDto> {
  const { memberIds, canManage, open } = await requireAccess(meetupId, viewerId);
  if (!open) {
    return {
      open,
      canManage,
      viewer: { source: null, pin: null },
      people: [],
      locatedCount: 0,
      candidates: [],
    };
  }

  const [origins, areas, users, votes] = await Promise.all([
    repo.listOrigins(meetupId),
    repo.findAreas(memberIds),
    eventsRepo.findPublicUsersByIds(memberIds),
    repo.listVotes(meetupId),
  ]);
  const relations = await batchRelationsFor(viewerId, [...users.values()]);
  const toArea = ({ lat, lng }: Area): Area => ({ lat, lng });

  const resolveOrigin = (userId: string): { source: OriginSource; at: Area } | null => {
    const own = (enteredBy: 'self' | 'host') =>
      origins.find((o) => o.userId === userId && o.enteredBy === enteredBy);
    const self = own('self');
    if (self) return { source: 'self', at: toArea(self) };
    const profile = areas.get(userId);
    if (profile) return { source: 'profile', at: profile };
    const host = own('host');
    return host ? { source: 'host', at: toArea(host) } : null;
  };

  const located: Area[] = [];
  const people: MidpointPersonDto[] = memberIds.map((userId) => {
    const origin = resolveOrigin(userId);
    if (origin) located.push(origin.at);
    const hostOrigin = origins.find((o) => o.userId === userId && o.enteredBy === 'host');
    return {
      key: userId,
      userId,
      name: maskUser(users.get(userId), viewerId, relations).name,
      located: !!origin,
      hostOriginId: canManage ? (hostOrigin?.id ?? null) : null,
    };
  });
  for (const guest of origins.filter((o) => o.guestName !== null)) {
    located.push(toArea(guest));
    people.push({
      key: guest.id,
      userId: null,
      name: guest.guestName!,
      located: true,
      hostOriginId: canManage ? guest.id : null,
    });
  }

  const viewerOrigin = memberIds.includes(viewerId) ? resolveOrigin(viewerId) : null;
  return {
    open,
    canManage,
    viewer: {
      source: viewerOrigin?.source ?? null,
      pin: viewerOrigin?.source === 'self' ? viewerOrigin.at : null,
    },
    people,
    locatedCount: located.length,
    candidates: await rankCandidates(
      located,
      viewerOrigin?.at ?? null,
      votes.filter((vote) => memberIds.includes(vote.userId)),
      viewerId,
    ),
  };
}

async function rankCandidates(
  origins: Area[],
  viewerAt: Area | null,
  votes: { userId: string; cafeId: string }[],
  viewerId: string,
): Promise<MidpointCandidateDto[]> {
  if (origins.length < MIDPOINT_MIN_ORIGINS) return [];
  const votedIds = new Set(votes.map((vote) => vote.cafeId));
  return rankMidpointCafes(origins, await repo.listLocatedCafes())
    .filter(({ cafe }, index) => index < MIDPOINT_CANDIDATE_LIMIT || votedIds.has(cafe.id))
    .map(({ cafe, farthestKm, averageKm }) => {
      const cafeVotes = votes.filter((vote) => vote.cafeId === cafe.id);
      return {
        cafe: { id: cafe.id, slug: cafe.slug, name: cafe.name, addressLine: cafe.addressLine },
        farthestKm: roundKm(farthestKm),
        averageKm: roundKm(averageKm),
        viewerKm: viewerAt ? roundKm(distanceKm(viewerAt, cafe)) : null,
        votes: cafeVotes.length,
        viewerVoted: cafeVotes.some((vote) => vote.userId === viewerId),
      };
    });
}

export async function setOwnOriginService(
  meetupId: string,
  userId: string,
  at: Area,
): Promise<void> {
  requireMember(await requireOpen(meetupId, userId), userId);
  await repo.saveOrigin({ meetupId, userId, guestName: null, enteredBy: 'self', ...at });
}

export async function deleteOwnOriginService(meetupId: string, userId: string): Promise<void> {
  await repo.deleteSelfOrigin(meetupId, userId);
}

export async function addHostOriginService(
  meetupId: string,
  hostId: string,
  { userId, guestName, lat, lng }: HostOriginInput,
): Promise<void> {
  const access = await requireManager(meetupId, hostId);
  if (userId !== undefined && !access.memberIds.includes(userId)) {
    throw new ApiError('VALIDATION_FAILED', 422, 'Người này chưa tham gia Kèo');
  }
  if (guestName !== undefined) {
    const guests = (await repo.listOrigins(meetupId)).filter((o) => o.guestName !== null);
    if (guests.length >= MAX_GUESTS) {
      throw new ApiError('CONFLICT', 409, 'Đã đạt giới hạn 30 khách nhập tay');
    }
  }
  await repo.saveOrigin({
    meetupId,
    userId: userId ?? null,
    guestName: guestName ?? null,
    enteredBy: 'host',
    lat,
    lng,
  });
}

export async function deleteHostOriginService(
  meetupId: string,
  hostId: string,
  originId: string,
): Promise<void> {
  await requireManager(meetupId, hostId);
  if (!(await repo.deleteHostOrigin(meetupId, originId))) {
    throw new ApiError('NOT_FOUND', 404, 'Không tìm thấy vị trí này');
  }
}

export async function voteService(
  meetupId: string,
  userId: string,
  cafeId: string,
  voted: boolean,
): Promise<void> {
  requireMember(await requireOpen(meetupId, userId), userId);
  if (!voted) return repo.removeVote(meetupId, userId, cafeId);
  if (!(await repo.isLocatedCafe(cafeId))) {
    throw new ApiError('VALIDATION_FAILED', 422, 'Quán không hợp lệ');
  }
  await repo.addVote(meetupId, userId, cafeId);
}
