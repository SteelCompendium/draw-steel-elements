# Hero with a class that does not resolve

ABOVE

```ds-hero
name: Torin Stonefist
level: 3
class: scc.v1:mcdm.heroes.v1/class/no-such-class
characteristics: { might: 2, agility: 2, reason: -1, intuition: 0, presence: 1 }
state:
  stamina: { current: 31, temp: 0 }
```

BETWEEN

```ds-hero
name: Torin Stonefist
level: 3
class: scc.v1:mcdm.heroes.v1/class/no-such-class
max_stamina: 48
characteristics: { might: 2, agility: 2, reason: -1, intuition: 0, presence: 1 }
state:
  stamina: { current: 31, temp: 0 }
```

BELOW
