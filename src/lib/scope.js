import { useCallback, useEffect, useState } from 'react';
import { supabase, fnErrText } from '../supabase.js';

// The teachers of a class, embedded in a classes query: main teacher first, then by name.
export const TEACHERS = 'teachers:class_teachers(teacher_id, teacher:profiles!class_teachers_teacher_id_fkey(id, full_name))';
export function teacherList(cls) {
  return (cls?.teachers || [])
    .map((x) => ({ id: x.teacher_id, full_name: x.teacher?.full_name || '', main: x.teacher_id === cls.teacher_id }))
    .sort((a, b) => (b.main - a.main) || a.full_name.localeCompare(b.full_name));
}
export const teacherNames = (cls) => teacherList(cls).map((x) => x.full_name).filter(Boolean);

// Classes a teacher teaches, as main teacher or added teacher, oldest first.
export async function teachingClasses(teacherId, columns = '*') {
  const { data } = await supabase.from('class_teachers').select(`cls:classes(${columns})`).eq('teacher_id', teacherId);
  return (data || []).map((r) => r.cls).filter(Boolean).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
}

// Who and what the signed-in person can look at.
//   teacher → the classes they teach, as main or added teacher (one selected at a time)
//   student → their own classes
//   parent  → their linked children (one selected) and that child's classes
export function useScope(profile) {
  const [state, setState] = useState({ loading: true, classes: [], children: [], memberships: [] });

  const load = useCallback(async () => {
    if (profile.role === 'teacher') {
      const classes = await teachingClasses(profile.id, `*, ${TEACHERS}`);
      setState({ loading: false, classes, children: [], memberships: [] });
    } else if (profile.role === 'student') {
      const { data } = await supabase.from('class_members')
        .select(`class_id, student_id, classes(id, name, teacher_id, ${TEACHERS})`).eq('student_id', profile.id);
      setState({ loading: false, classes: (data || []).map((m) => m.classes).filter(Boolean), children: [], memberships: data || [] });
    } else {
      const { data: links } = await supabase.from('parent_links')
        .select('student_id, student:profiles!parent_links_student_id_fkey(id, full_name)').eq('parent_id', profile.id);
      const kids = (links || []).map((l) => l.student).filter(Boolean).sort((a, b) => a.full_name.localeCompare(b.full_name));
      let memberships = [];
      if (kids.length) {
        const { data } = await supabase.from('class_members')
          .select(`class_id, student_id, classes(id, name, teacher_id, ${TEACHERS})`).in('student_id', kids.map((k) => k.id));
        memberships = data || [];
      }
      const seen = new Map();
      memberships.forEach((m) => m.classes && seen.set(m.class_id, m.classes));
      setState({ loading: false, classes: [...seen.values()], children: kids, memberships });
    }
  }, [profile.id, profile.role]);

  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load };
}

// Students in a class, sorted by name (teacher view).
export function useRoster(classId) {
  const [roster, setRoster] = useState([]);
  useEffect(() => {
    let off = false;
    if (!classId) { setRoster([]); return; }
    supabase.from('class_members').select('student_id, student:profiles(id, full_name)').eq('class_id', classId)
      .then(({ data }) => {
        if (off) return;
        setRoster((data || []).map((m) => m.student).filter(Boolean).sort((a, b) => a.full_name.localeCompare(b.full_name)));
      });
    return () => { off = true; };
  }, [classId]);
  return roster;
}

export async function callFn(name, body) {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) throw new Error(await fnErrText(error, name));
  return data;
}

// Parents (name + phone for WhatsApp) of the given students: { studentId: [parent…] }.
export function useParents(studentIds) {
  const [map, setMap] = useState({});
  const key = studentIds.join();
  useEffect(() => {
    let off = false;
    if (!studentIds.length) { setMap({}); return; }
    supabase.from('parent_links').select('student_id, parent:profiles!parent_links_parent_id_fkey(id, full_name, phone)')
      .in('student_id', studentIds).then(({ data }) => {
        if (off) return;
        const m = {};
        (data || []).forEach((l) => { if (l.parent) (m[l.student_id] ||= []).push(l.parent); });
        setMap(m);
      });
    return () => { off = true; };
  }, [key]);
  return map;
}
