"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { EventCategory, EventVisibility, type AdminEventView, type CreateEventInput } from "@campuspass/shared";
import { Button, Field, Input, Notice, Select, Textarea } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { categoryLabel, isoToLocalInput, localInputToIso } from "@/lib/format";

/**
 * The form works with what the inputs give us (local date-times, comma-separated tags) and converts
 * to the API's shape on submit. The API re-validates everything with the shared schema.
 */
const formSchema = z
  .object({
    title: z.string().trim().min(3, "Title is too short").max(150),
    description: z.string().trim().min(10, "Describe the event in a few lines").max(5000),
    category: z.enum(EventCategory),
    tags: z.string().max(400),
    venue: z.string().trim().min(2, "Enter the venue").max(200),
    startsAt: z.string().min(1, "Choose a start time"),
    endsAt: z.string().min(1, "Choose an end time"),
    registrationClosesAt: z.string().min(1, "Choose when registration closes"),
    capacity: z.coerce.number<string>().int("Whole number").min(1, "At least 1 seat"),
    visibility: z.enum(EventVisibility),
  })
  .superRefine((v, ctx) => {
    if (v.startsAt && v.endsAt && v.endsAt <= v.startsAt)
      ctx.addIssue({ code: "custom", path: ["endsAt"], message: "End time must be after the start time" });
    if (v.startsAt && v.registrationClosesAt && v.registrationClosesAt > v.startsAt)
      ctx.addIssue({ code: "custom", path: ["registrationClosesAt"], message: "Must be at or before the start time" });
  });
type In = z.input<typeof formSchema>;
type Out = z.output<typeof formSchema>;

export function toApiPayload(v: Out): CreateEventInput {
  return {
    title: v.title,
    description: v.description,
    category: v.category,
    tags: v.tags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean),
    venue: v.venue,
    startsAt: localInputToIso(v.startsAt),
    endsAt: localInputToIso(v.endsAt),
    registrationClosesAt: localInputToIso(v.registrationClosesAt),
    capacity: v.capacity,
    visibility: v.visibility,
  };
}

function defaults(e?: AdminEventView): In {
  if (!e) {
    return {
      title: "",
      description: "",
      category: "WORKSHOP",
      tags: "",
      venue: "",
      startsAt: "",
      endsAt: "",
      registrationClosesAt: "",
      capacity: "50",
      visibility: "OPEN",
    };
  }
  return {
    title: e.title,
    description: e.description,
    category: e.category,
    tags: e.tags.join(", "),
    venue: e.venue,
    startsAt: isoToLocalInput(e.startsAt),
    endsAt: isoToLocalInput(e.endsAt),
    registrationClosesAt: isoToLocalInput(e.registrationClosesAt),
    capacity: String(e.capacity),
    visibility: e.visibility,
  };
}

export function EventForm({
  event,
  submitLabel,
  pending,
  error,
  onSubmit,
}: {
  event?: AdminEventView;
  submitLabel: string;
  pending: boolean;
  error: Error | null;
  onSubmit: (payload: CreateEventInput) => void;
}) {
  const form = useForm<In, unknown, Out>({ resolver: zodResolver(formSchema), defaultValues: defaults(event) });
  const { errors } = form.formState;
  const serverFields = error instanceof ApiError ? error.fieldErrors : {};
  const err = (name: keyof In) => errors[name]?.message ?? serverFields[name];

  return (
    <form className="space-y-6" noValidate onSubmit={form.handleSubmit((v) => onSubmit(toApiPayload(v)))}>
      {error && <Notice tone="error">{error.message}</Notice>}
      <Field label="Title" htmlFor="title" error={err("title")}>
        <Input id="title" aria-invalid={!!err("title")} {...form.register("title")} />
      </Field>
      <Field label="Description" htmlFor="description" error={err("description")} hint="What will happen, who it's for, what to bring.">
        <Textarea id="description" rows={7} aria-invalid={!!err("description")} {...form.register("description")} />
      </Field>
      <div className="grid gap-6 sm:grid-cols-2">
        <Field label="Category" htmlFor="category" error={err("category")}>
          <Select id="category" {...form.register("category")}>
            {Object.values(EventCategory).map((c) => (
              <option key={c} value={c}>
                {categoryLabel[c]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Tags" htmlFor="tags" error={err("tags")} hint="Comma-separated, e.g. ai, robotics">
          <Input id="tags" {...form.register("tags")} />
        </Field>
      </div>
      <Field label="Venue" htmlFor="venue" error={err("venue")}>
        <Input id="venue" placeholder="Main Auditorium, Block A" aria-invalid={!!err("venue")} {...form.register("venue")} />
      </Field>
      <div className="grid gap-6 sm:grid-cols-3">
        <Field label="Starts (IST)" htmlFor="startsAt" error={err("startsAt")}>
          <Input id="startsAt" type="datetime-local" aria-invalid={!!err("startsAt")} {...form.register("startsAt")} />
        </Field>
        <Field label="Ends (IST)" htmlFor="endsAt" error={err("endsAt")}>
          <Input id="endsAt" type="datetime-local" aria-invalid={!!err("endsAt")} {...form.register("endsAt")} />
        </Field>
        <Field label="Registration closes" htmlFor="registrationClosesAt" error={err("registrationClosesAt")}>
          <Input id="registrationClosesAt" type="datetime-local" aria-invalid={!!err("registrationClosesAt")} {...form.register("registrationClosesAt")} />
        </Field>
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        <Field
          label="Capacity"
          htmlFor="capacity"
          error={err("capacity")}
          hint={event ? `${event.reserved} seats are taken right now; capacity can't go below that.` : "Free event — one seat per student."}
        >
          <Input id="capacity" type="number" min={1} inputMode="numeric" aria-invalid={!!err("capacity")} {...form.register("capacity")} />
        </Field>
        <Field label="Who can register" htmlFor="visibility" error={err("visibility")}>
          <Select id="visibility" {...form.register("visibility")}>
            <option value="OPEN">Students from any college</option>
            <option value="COLLEGE_ONLY">Only students of my college</option>
          </Select>
        </Field>
      </div>
      <Button type="submit" variant="accent" size="lg" loading={pending}>
        {submitLabel}
      </Button>
    </form>
  );
}
