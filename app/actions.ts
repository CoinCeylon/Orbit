"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAccount, requireAdmin } from "@/lib/auth";
import { appOrigin } from "@/lib/config";
import {
  OrbitError, acceptTerms, activateCircle, contribute, createCircle, createInvite, createSample,
  fundReserve, joinCircle, openDispute, settleRound,
} from "@/lib/circles";
import { createReceipt, revokeReceipt } from "@/lib/receipts";
import { publishTerms, resolveDispute, updateGuide } from "@/lib/admin";

export type ActionState = { status: "ready" | "success" | "error"; message?: string; link?: string };
const success = (message: string, link?: string): ActionState => ({ status: "success", message, link });
const idField = z.string().uuid();
const roundField = z.coerce.number().int().min(1).max(10);
const versionField = z.coerce.number().int().positive();
const tokenField = z.string().regex(/^[\w-]{43}$/);
const hashField = z.string().regex(/^[a-f0-9]{64}$/);
const textField = (min: number, max: number) => z.string().trim().min(min).max(max);
const fields = <Schema extends z.ZodType>(schema: Schema, form: FormData) => schema.parse(Object.fromEntries(form.entries()));

async function perform(
  work: () => Promise<ActionState>, path?: string,
): Promise<ActionState> {
  try {
    const result = await work();
    if (path) revalidatePath(path, path.includes("[") ? "page" : undefined);
    return result;
  } catch (error) {
    if (error instanceof OrbitError) return { status: "error", message: error.message };
    if (error instanceof z.ZodError) return { status: "error", message: "Check the form values and try again." };
    console.error("Orbit could not complete a database operation.", error instanceof Error ? error.name : "Unexpected error");
    return { status: "error", message: "Orbit could not save this change. Try again." };
  }
}

export async function acceptTermsAction(_: ActionState, form: FormData) {
  const user = await requireAccount();
  return perform(async () => {
    const { version } = fields(z.object({ version: versionField, accept: z.literal("yes") }), form);
    await acceptTerms(user.id, version);
    return success("Terms accepted.");
  }, "/dashboard");
}

export async function createCircleAction(_: ActionState, form: FormData) {
  const user = await requireAccount();
  let location = "";
  const result = await perform(async () => {
    const options = fields(z.object({
      name: textField(2, 60), hours: z.coerce.number().int().min(1).max(720),
      grace: z.coerce.number().int().min(0).max(168), funder: roundField, agreed: z.literal("yes"),
    }), form);
    location = "/circles/" + await createCircle(user.id, options);
    return success("Circle created.");
  });
  if (location) redirect(location);
  return result;
}

export async function sampleAction(_: ActionState, form: FormData) {
  const user = await requireAccount();
  let location = "";
  const result = await perform(async () => {
    const { scenario } = fields(z.object({ scenario: z.enum(["waiting", "covered", "short"]) }), form);
    location = "/circles/" + await createSample(user.id, scenario);
    return success("Practice circle created.");
  });
  if (location) redirect(location);
  return result;
}

export async function inviteAction(_: ActionState, form: FormData) {
  const user = await requireAccount();
  return perform(async () => {
    const { id, slot } = fields(z.object({ id: idField, slot: roundField }), form);
    const invite = await createInvite(id, user.id, slot);
    return success("Invite created for slot " + slot + ". It expires in seven days.", appOrigin + "/join/" + invite);
  });
}

export async function joinAction(_: ActionState, form: FormData) {
  const user = await requireAccount();
  let location = "";
  const result = await perform(async () => {
    const values = fields(z.object({ token: tokenField, hash: hashField, version: versionField, agreed: z.literal("yes") }), form);
    location = "/circles/" + await joinCircle(values.token, user.id, values.hash, values.version);
    return success("Circle joined.");
  });
  if (location) redirect(location);
  return result;
}

export async function activateAction(_: ActionState, form: FormData) {
  const user = await requireAccount();
  return perform(async () => {
    const { id } = fields(z.object({ id: idField }), form);
    await activateCircle(id, user.id);
    return success("Round one is open.");
  }, "/circles/[id]");
}

export async function contributeAction(_: ActionState, form: FormData) {
  const user = await requireAccount();
  return perform(async () => {
    const { id, round } = fields(z.object({ id: idField, round: roundField }), form);
    await contribute(id, user.id, round);
    return success("Your simulated contribution was recorded.");
  }, "/circles/[id]");
}

export async function fundAction(_: ActionState, form: FormData) {
  const user = await requireAccount();
  return perform(async () => {
    const { id, amount } = fields(z.object({ id: idField, amount: z.coerce.number().int().min(1).max(10000) }), form);
    await fundReserve(id, user.id, amount);
    return success("Simulated reserve funded.");
  }, "/circles/[id]");
}

export async function settleAction(_: ActionState, form: FormData) {
  const user = await requireAccount();
  return perform(async () => {
    const { id, round } = fields(z.object({ id: idField, round: roundField }), form);
    await settleRound(id, user.id, round);
    return success("Simulated settlement recorded.");
  }, "/circles/[id]");
}

export async function disputeAction(_: ActionState, form: FormData) {
  const user = await requireAccount();
  return perform(async () => {
    const { id, subject, body } = fields(z.object({ id: idField, subject: textField(3, 100), body: textField(10, 2000) }), form);
    await openDispute(user.id, id, subject, body);
    return success("Your dispute has been opened.");
  }, "/circles/[id]");
}

export async function shareAction(_: ActionState, form: FormData) {
  const user = await requireAccount();
  return perform(async () => {
    const { id, round } = fields(z.object({ id: idField, round: roundField }), form);
    const token = await createReceipt(user.id, id, round);
    return success("Demo receipt link created. It expires after 24 hours.", appOrigin + "/verify/" + token);
  }, "/receipts");
}

export async function revokeAction(_: ActionState, form: FormData) {
  const user = await requireAccount();
  return perform(async () => {
    const { id } = fields(z.object({ id: idField }), form);
    await revokeReceipt(user.id, id);
    return success("Share link revoked.");
  }, "/receipts");
}

export async function publishTermsAction(_: ActionState, form: FormData) {
  const user = await requireAdmin();
  return perform(async () => {
    const { title, body } = fields(z.object({ title: textField(3, 100), body: textField(20, 12000) }), form);
    await publishTerms(user.id, title, body);
    revalidatePath("/terms");
    return success("A new terms version is published.");
  }, "/admin");
}

export async function guideAction(_: ActionState, form: FormData) {
  const user = await requireAdmin();
  return perform(async () => {
    const { title, video } = fields(z.object({ title: textField(3, 100), video: textField(0, 400) }), form);
    await updateGuide(user.id, title, video);
    revalidatePath("/guide");
    return success("Guide updated.");
  }, "/admin");
}

export async function resolveAction(_: ActionState, form: FormData) {
  const user = await requireAdmin();
  return perform(async () => {
    const { id, body } = fields(z.object({ id: idField, body: textField(10, 2000) }), form);
    await resolveDispute(user.id, id, body);
    return success("Dispute resolved.");
  }, "/admin");
}
