"use client";

import { ClipboardList } from "lucide-react";
import * as React from "react";
import type { EditorFormField, FormEdits, FormFieldValue } from "@/lib/pdf/form-fields";

const inputClass =
  "w-full min-h-9 rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-950";

function FormField({
  field,
  value,
  onChange,
}: {
  field: EditorFormField;
  value: FormFieldValue;
  onChange: (value: FormFieldValue) => void;
}) {
  const id = React.useId();
  const label = field.name.replace(/[_-]/g, " ");

  if (field.kind === "checkbox") {
    return (
      <label className="flex min-h-9 items-center gap-2 text-sm">
        <input type="checkbox" checked={value === true} onChange={(event) => onChange(event.currentTarget.checked)} />
        {label}
      </label>
    );
  }

  if (field.kind === "radio") {
    return (
      <fieldset>
        <legend className="text-sm font-medium">{label}</legend>
        <div className="flex flex-wrap gap-x-4">
          {field.options.map((option) => (
            <label key={option.value} className="flex min-h-9 items-center gap-2 text-sm">
              <input
                type="radio" name={id} value={option.value} checked={option.value === value}
                onChange={() => onChange(option.value)}
              />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }

  const text = typeof value === "string" ? value : "";
  const textProps = {
    id,
    value: text,
    maxLength: field.kind === "text" ? field.maxLength : undefined,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.currentTarget.value),
    className: inputClass,
    autoComplete: "off",
  };

  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      {field.kind === "select" ? (
        <select id={id} className={inputClass} value={text} onChange={(event) => onChange(event.currentTarget.value)}>
          {!text && !field.options.some((option) => option.value === "") && (
            <option value="" disabled>Choose an option</option>
          )}
          {field.options.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      ) : field.kind === "text" && field.multiline ? (
        <textarea {...textProps} rows={3} />
      ) : (
        <input {...textProps} type="text" />
      )}
    </div>
  );
}

export function FormFieldsPanel({
  fields,
  edits,
  onChange,
}: {
  fields: EditorFormField[];
  edits?: FormEdits;
  onChange: (name: string, value: FormFieldValue) => void;
}) {
  return (
    <details
      className="mb-4 w-full max-w-xl select-text rounded-xl border border-neutral-200 bg-white text-neutral-900 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <summary className="min-h-11 cursor-pointer px-4 py-3 text-sm font-semibold">
        <ClipboardList className="mx-1 inline size-4" aria-hidden="true" />
        Form fields on this page <span className="font-normal text-neutral-600 dark:text-neutral-400">({fields.length})</span>
      </summary>
      <div className="space-y-3 border-t border-neutral-200 px-4 py-3 dark:border-neutral-800">
        {fields.map((field) => (
          <FormField
            key={field.name}
            field={field}
            value={edits?.get(field.name) ?? field.value}
            onChange={(value) => onChange(field.name, value)}
          />
        ))}
      </div>
    </details>
  );
}
