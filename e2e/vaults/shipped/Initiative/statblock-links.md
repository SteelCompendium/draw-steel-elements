# Initiative tracker with statblock links

ABOVE

```ds-initiative
heroes:
  - name: Alice Alpha
    max_stamina: 30
  - statblock: Initiative/statblocks/Wolf
enemy_groups:
  - name: Bandits
    creatures:
      - statblock: Initiative/statblocks/Bandit
        amount: 2
  - name: Rat Squad
    is_squad: true
    creatures:
      - statblock: Initiative/statblocks/Rat
        amount: 3
        squad_role: minion
```

BELOW
