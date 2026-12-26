# Initiative tracker with two squads of one name, as a released version saved it

ABOVE

```ds-initiative
heroes:
  - name: "Alice Alpha"
    max_stamina: 30
enemy_groups:
  - name: "River"
    is_squad: true
    selectedInstanceKey: "2-1"
    creatures:
      - name: "Flow"
        max_stamina: 3
        amount: 2
        squad_role: minion
      - name: "Flow"
        max_stamina: 3
        amount: 2
        squad_role: minion
      - name: "Warden"
        max_stamina: 40
        amount: 1
        squad_role: captain
        captain_of: "Flow"
malice:
  value: 3
```

BELOW
