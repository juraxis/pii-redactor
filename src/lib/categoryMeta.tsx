import { User, MapPin, Mail, Phone, Link as LinkIcon, Calendar, CreditCard, KeyRound } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Category } from './redact';

type Meta = { label: string; color: string; icon: ReactNode };

export const CATEGORY_META: Record<Category, Meta> = {
  private_person: { label: 'Persons', color: 'bg-rose-500', icon: <User className="w-4 h-4" /> },
  private_address: { label: 'Addresses', color: 'bg-emerald-500', icon: <MapPin className="w-4 h-4" /> },
  private_email: { label: 'Emails', color: 'bg-amber-500', icon: <Mail className="w-4 h-4" /> },
  private_phone: { label: 'Phones', color: 'bg-indigo-500', icon: <Phone className="w-4 h-4" /> },
  private_url: { label: 'URLs', color: 'bg-sky-500', icon: <LinkIcon className="w-4 h-4" /> },
  private_date: { label: 'Dates', color: 'bg-fuchsia-500', icon: <Calendar className="w-4 h-4" /> },
  account_number: { label: 'Account numbers', color: 'bg-orange-500', icon: <CreditCard className="w-4 h-4" /> },
  secret: { label: 'Secrets', color: 'bg-red-600', icon: <KeyRound className="w-4 h-4" /> },
};
