import { Directive, ElementRef, forwardRef, inject } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

/** Prefijo de Argentina: queda fijo al principio del campo. */
const PREFIX = '+54 ';
/** Un número argentino sin el 0 del área ni el 15: código de área + número = 10 dígitos. */
const NATIONAL_DIGITS = 10;

/**
 * Lo que va después del +54: solo dígitos, espacios y guiones, como mucho 12 dígitos (al guardar se exige 10).
 * Acepta lo que se pega en cualquier formato ("+54 9 11 5555-5555", "011 5555 5555") y lo limpia.
 */
function national(raw: string): string {
  let s = raw.replace(/[^\d\s-]/g, '').replace(/\s+/g, ' ').trimStart();
  const digits = () => s.replace(/\D/g, '');
  // Pegado con el país adelante ("54 9 ..."): se saca, y el 9 de celular si sobra.
  if (raw.trim().startsWith('+') || (digits().startsWith('54') && digits().length > NATIONAL_DIGITS)) {
    s = s.replace(/^\s*5\s*4\s*/, '');
    if (digits().length > NATIONAL_DIGITS && digits().startsWith('9')) s = s.replace(/^\s*9\s*/, '');
  }
  // El 0 del código de área no va con el +54.
  s = s.replace(/^\s*0+/, '');
  // Corta en el dígito número 12 (conserva espacios y guiones hasta ahí).
  let count = 0;
  let out = '';
  for (const ch of s) {
    if (/\d/.test(ch)) {
      // Deja escribir 2 de más (por ejemplo con el 15): al guardar se avisa que tienen que ser 10.
      if (count === NATIONAL_DIGITS + 2) break;
      count++;
    }
    out += ch;
  }
  return out.replace(/-{2,}/g, '-');
}

/** Sin espacios ni guiones: lo agrupa como los números más comunes (11 xxxx-xxxx / 387 xxx-xxxx). */
function group(nat: string): string {
  if (/[\s-]/.test(nat.trim())) return nat.trim();
  const d = nat.replace(/\D/g, '');
  if (d.length !== NATIONAL_DIGITS) return d;
  return d.startsWith('11') ? `${d.slice(0, 2)} ${d.slice(2, 6)}-${d.slice(6)}` : `${d.slice(0, 3)} ${d.slice(3, 6)}-${d.slice(6)}`;
}

/** Texto del campo → valor guardado: "+54 387 512-3344", o "" si no hay número. */
function toModel(nat: string): string {
  const n = nat.trim();
  return n.replace(/\D/g, '') ? PREFIX + n : '';
}

/** Valor guardado (cualquier formato viejo) → lo que va después del +54. */
function fromModel(value: string): string {
  const v = value.trim();
  if (!v) return '';
  return national(v.startsWith('+54') ? v.slice(3) : v);
}

/** Solo los dígitos del número sin país (código de área sin 0 + número), de cualquier formato guardado. */
export function phoneDigits(value: string | null | undefined): string {
  return fromModel(value ?? '').replace(/\D/g, '');
}

/** "" si está vacío o completo; si no, el mensaje para mostrar. */
export function phoneError(value: string | null | undefined): string | null {
  const d = fromModel(value ?? '').replace(/\D/g, '');
  if (!d || d.length === NATIONAL_DIGITS) return null;
  return 'El teléfono tiene que tener 10 números: código de área sin el 0 y el número sin el 15. Ej.: 387 512-3344.';
}

/**
 * Teléfono de Argentina: `<input appPhone [(ngModel)]="phone" />`.
 * - Arranca con +54 fijo (no se puede borrar) y solo deja escribir números, espacios y guiones.
 * - 10 dígitos: código de área sin 0 + número sin 15 (si escribe el 15, al guardar se le avisa). Saca solo el 0, y el 54 o el 9 si se pega.
 * - Al salir, si se escribió todo junto, lo agrupa: "+54 11 5555-5555" / "+54 387 512-3344".
 * - El modelo queda "+54 387 512-3344", o "" si no se escribió número.
 */
@Directive({
  selector: 'input[appPhone]',
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => PhoneField), multi: true }],
  host: {
    type: 'tel',
    inputmode: 'tel',
    autocomplete: 'tel',
    '[attr.placeholder]': "'+54 387 512-3344'",
    '(focus)': 'onFocus()',
    '(blur)': 'onBlur()',
    '(input)': 'onInput()',
    '(keydown)': 'onKeydown($event)',
  },
})
export class PhoneField implements ControlValueAccessor {
  private readonly el = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
  private onChange: (v: string) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  writeValue(value: unknown): void {
    const nat = fromModel(value == null ? '' : String(value));
    this.el.value = nat ? PREFIX + group(nat) : document.activeElement === this.el ? PREFIX : '';
  }
  registerOnChange(fn: (v: string) => void): void {
    this.onChange = fn;
  }
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }
  setDisabledState(disabled: boolean): void {
    this.el.disabled = disabled;
  }

  protected onFocus(): void {
    if (!this.el.value) this.el.value = PREFIX;
    // Cursor después del prefijo, nunca adentro.
    setTimeout(() => {
      const end = this.el.value.length;
      if ((this.el.selectionStart ?? 0) < PREFIX.length) this.el.setSelectionRange(end, end);
    });
  }

  protected onBlur(): void {
    const nat = this.nationalPart();
    this.el.value = nat.replace(/\D/g, '') ? PREFIX + group(nat) : '';
    this.onChange(toModel(this.el.value.slice(PREFIX.length)));
    this.onTouched();
  }

  protected onKeydown(e: KeyboardEvent): void {
    const start = this.el.selectionStart ?? 0;
    const end = this.el.selectionEnd ?? 0;
    // No se puede borrar ni escribir dentro del +54.
    if ((e.key === 'Backspace' && start <= PREFIX.length && start === end) || (e.key === 'Delete' && start < PREFIX.length)) {
      e.preventDefault();
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      if (!/[\d\s-]/.test(e.key)) {
        e.preventDefault();
        return;
      }
      if (start < PREFIX.length) this.el.setSelectionRange(this.el.value.length, this.el.value.length);
    }
  }

  protected onInput(): void {
    const caretFromEnd = this.el.value.length - (this.el.selectionEnd ?? this.el.value.length);
    const nat = this.nationalPart();
    this.el.value = PREFIX + nat;
    const pos = Math.max(PREFIX.length, this.el.value.length - caretFromEnd);
    this.el.setSelectionRange(pos, pos);
    this.onChange(toModel(nat));
  }

  /** Lo escrito después del prefijo, limpio (también si se pegó o se borró parte del +54). */
  private nationalPart(): string {
    const v = this.el.value;
    return national(v.startsWith(PREFIX) ? v.slice(PREFIX.length) : v.replace(/^\+?5?4?\s?/, ''));
  }
}
