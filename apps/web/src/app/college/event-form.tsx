"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  EventVisibility,
  POSTER_ALLOWED_TYPES,
  POSTER_MAX_BYTES,
  type AdminEventView,
  type UpdateEventInput,
} from "@campuspass/shared";
import { Button, Field, Input, Notice, Select, Textarea } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { isoToLocalInput, localInputToIso } from "@/lib/format";

/**
 * The form works with what the inputs give us (IST date-times as text) and converts to the API's
 * shape on submit. The API re-validates everything with the shared schema.
 */
const formSchema = z
  .object({
    title: z.string().trim().min(3, "Title is too short").max(150),
    description: z.string().trim().min(10, "Describe the event in a few lines").max(5000),
    venue: z.string().trim().min(2, "Enter where it happens").max(200),
    startsAt: z.string().min(1, "Choose the date and start time"),
    endsAt: z.string().min(1, "Choose when it ends"),
    capacity: z.coerce.number<string>().int("Whole number").min(1, "At least 1 seat"),
    visibility: z.enum(EventVisibility),
  })
  .superRefine((v, ctx) => {
    if (v.startsAt && v.endsAt && v.endsAt <= v.startsAt) {
      ctx.addIssue({ code: "custom", path: ["endsAt"], message: "End must be after the start" });
    }
  });
type In = z.input<typeof formSchema>;
type Out = z.output<typeof formSchema>;

export type EventPayload = Required<
  Pick<UpdateEventInput, "title" | "description" | "venue" | "startsAt" | "endsAt" | "capacity" | "visibility">
>;

function toPayload(v: Out): EventPayload {
  return {
    title: v.title,
    description: v.description,
    venue: v.venue,
    startsAt: localInputToIso(v.startsAt),
    endsAt: localInputToIso(v.endsAt),
    capacity: v.capacity,
    visibility: v.visibility,
  };
}

function defaults(e?: AdminEventView): In {
  if (!e) return { title: "", description: "", venue: "", startsAt: "", endsAt: "", capacity: "50", visibility: "OPEN" };
  return {
    title: e.title,
    description: e.description,
    venue: e.venue,
    startsAt: isoToLocalInput(e.startsAt),
    endsAt: isoToLocalInput(e.endsAt),
    capacity: String(e.capacity),
    visibility: e.visibility,
  };
}

type Props =
  | {
      mode: "create";
      pending: "post" | "draft" | null;
      error: Error | null;
      /** `publish` = true for "Post", false for "Save as draft". */
      onSubmit: (payload: EventPayload, publish: boolean, poster: File | null) => void;
    }
  | {
      mode: "edit";
      event: AdminEventView;
      pending: boolean;
      error: Error | null;
      onSubmit: (payload: EventPayload) => void;
    };

export function EventForm(props: Props) {
  const form = useForm<In, unknown, Out>({
    resolver: zodResolver(formSchema),
    defaultValues: defaults(props.mode === "edit" ? props.event : undefined),
  });
  const [poster, setPoster] = useState<File | null>(null);
  const [posterError, setPosterError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const { errors } = form.formState;
  const serverFields = props.error instanceof ApiError ? props.error.fieldErrors : {};
  const err = (name: keyof In) => errors[name]?.message ?? serverFields[name];
  const submit = (publish: boolean) =>
    form.handleSubmit((v) => {
      if (props.mode === "create") props.onSubmit(toPayload(v), publish, poster);
      else props.onSubmit(toPayload(v));
    });

  return (
    <form className="space-y-6" noValidate onSubmit={submit(true)}>
      {props.error && !Object.keys(serverFields).length && <Notice tone="error">{props.error.message}</Notice>}

      {props.mode === "create" && (
        <Field label="Event poster (optional)" htmlFor="poster" error={posterError ?? undefined} hint="JPG, PNG or WebP, up to 2 MB.">
          <div className="flex items-center gap-4">
            {preview && (
              // eslint-disable-next-line @next/next/no-img-element -- local preview (object URL)
              <img src={preview} alt="Poster preview" className="h-24 w-20 rounded-md border border-line object-cover" />
            )}
            <Input
              id="poster"
              type="file"
              accept={POSTER_ALLOWED_TYPES.join(",")}
              className="py-2"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                setPosterError(null);
                if (preview) URL.revokeObjectURL(preview);
                if (file && !(POSTER_ALLOWED_TYPES as readonly string[]).includes(file.type)) {
                  setPosterError("Poster must be a JPG, PNG or WebP image.");
                  e.target.value = "";
                  return setPoster(null), setPreview(null);
                }
                if (file && file.size > POSTER_MAX_BYTES) {
                  setPosterError("Poster must be at most 2 MB.");
                  e.target.value = "";
                  return setPoster(null), setPreview(null);
                }
                setPoster(file);
                setPreview(file ? URL.createObjectURL(file) : null);
              }}
            />
          </div>
        </Field>
      )}

      <Field label="Title" htmlFor="title" error={err("title")}>
        <Input id="title" aria-invalid={!!err("title")} {...form.register("title")} />
      </Field>
      <Field label="About the event" htmlFor="description" error={err("description")} hint="What will happen, who it's for, what to bring.">
        <Textarea id="description" rows={7} aria-invalid={!!err("description")} {...form.register("description")} />
      </Field>
      <Field label="Venue" htmlFor="venue" error={err("venue")}>
        <Input id="venue" placeholder="Main Auditorium, Block A" aria-invalid={!!err("venue")} {...form.register("venue")} />
      </Field>
      <div className="grid gap-6 sm:grid-cols-2">
        <Field label="Date and start time (IST)" htmlFor="startsAt" error={err("startsAt")}>
          <Input id="startsAt" type="datetime-local" aria-invalid={!!err("startsAt")} {...form.register("startsAt")} />
        </Field>
        <Field label="Ends (IST)" htmlFor="endsAt" error={err("endsAt")}>
          <Input id="endsAt" type="datetime-local" aria-invalid={!!err("endsAt")} {...form.register("endsAt")} />
        </Field>
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        <Field label="Who can register" htmlFor="visibility" error={err("visibility")}>
          <Select id="visibility" {...form.register("visibility")}>
            <option value="OPEN">Open for all colleges</option>
            <option value="COLLEGE_ONLY">College only (my college&apos;s students)</option>
          </Select>
        </Field>
        <Field
          label="Capacity"
          htmlFor="capacity"
          error={err("capacity")}
          hint={
            props.mode === "edit"
              ? `${props.event.reserved} seats are taken right now; capacity can't go below that.`
              : "Number of seats. One per student."
          }
        >
          <Input id="capacity" type="number" min={1} inputMode="numeric" aria-invalid={!!err("capacity")} {...form.register("capacity")} />
        </Field>
      </div>
      <p className="text-sm text-ink-soft">Registration stays open until the event starts.</p>

      {props.mode === "create" ? (
        <div className="flex flex-wrap gap-3">
          <Button type="submit" variant="accent" size="lg" loading={props.pending === "post"} disabled={props.pending !== null}>
            Post
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="lg"
            loading={props.pending === "draft"}
            disabled={props.pending !== null}
            onClick={submit(false)}
          >
            Save as draft
          </Button>
        </div>
      ) : (
        <Button type="submit" variant="accent" size="lg" loading={props.pending}>
          Save changes
        </Button>
      )}
    </form>
  );
}
