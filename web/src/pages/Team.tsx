import { useCallback, useEffect, useState } from 'react'
import { AddUserDialog } from '../components/Dialogs'
import { IconPlus } from '../components/Icons'
import { Avatar, Badge } from '../components/ui'
import { type User, api, getUser } from '../lib/api'
import { PageHeader } from './Console'

type Member = User & { is_active: boolean }

export default function Team() {
  const [users, setUsers] = useState<Member[] | null>(null)
  const [adding, setAdding] = useState(false)
  const me = getUser()
  const load = useCallback(() => { api<Member[]>('/users').then(setUsers).catch(() => setUsers([])) }, [])
  useEffect(load, [load])

  return (
    <div className="mx-auto max-w-[960px] p-8">
      <PageHeader title="Team" description="People who can sign in to this console.">
        <button className="btn-primary" onClick={() => setAdding(true)}><IconPlus />Add member</button>
      </PageHeader>
      <div className="card divide-y divide-line">
        {users === null && [0, 1].map((i) => <div key={i} className="p-4"><div className="skeleton h-9" /></div>)}
        {users?.map((u) => (
          <div key={u.id} className="flex items-center gap-3 px-5 py-3.5">
            <Avatar name={u.name} size={36} />
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-medium text-fg">{u.name}{u.id === me?.id && <span className="ml-2 text-xs font-normal text-muted">(you)</span>}</div>
              <div className="truncate text-xs text-muted">{u.email}</div>
            </div>
            <Badge tone={u.role === 'admin' ? 'accent' : 'idle'}>{u.role === 'admin' ? 'Admin' : 'Technician'}</Badge>
            {!u.is_active && <Badge tone="danger">Disabled</Badge>}
          </div>
        ))}
      </div>
      {adding && <AddUserDialog onClose={() => setAdding(false)} onCreated={load} />}
    </div>
  )
}
