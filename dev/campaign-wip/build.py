import re
p='/home/user/motohunter/Dirtbike3D_v4.5.2.js'
s=open(p).read()
parts=[open('/home/user/tools/'+f).read() for f in ['camp_core.js','camp_runtime.js','camp_world.js','camp_missions.js','camp_garage.js']]
a=s.index('// ==== CAMPAIGN BEGIN\n')+len('// ==== CAMPAIGN BEGIN\n'); b=s.index('// ==== CAMPAIGN END')
s=s[:a]+''.join(parts).strip('\n')+'\n'+s[b:]
open(p,'w').write(s)
print('built', s.count('\n'))
