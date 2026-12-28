"""Reproducible offline geometry/stitch checks; run following bake-terrain.py --check."""
from importlib.util import spec_from_file_location,module_from_spec
from pathlib import Path
from itertools import product
import sys
sys.dont_write_bytecode=True
import numpy as np
spec=spec_from_file_location('terrain_bake', Path(__file__).with_name('bake-terrain.py'))
art=module_from_spec(spec);spec.loader.exec_module(art)
for corners in product([0,art.TRACK],repeat=4):
    src=np.asarray(corners).reshape(2,2)
    mask=art.dual_grid(src)
    assert np.array_equal(mask[8::16,8::16],src)
    assert set(np.unique(mask))<=set(corners)
    if len(set(corners))==1: assert np.all(mask==corners[0])
# Angled + concave corners must differ from the old orthogonal tiles and agree on shared world edges.
one=np.array([[0,0],[0,art.WATER]])
assert np.any(art.dual_grid(one)!=np.repeat(np.repeat(one,16,axis=0),16,axis=1))
c=np.array([[0,art.WALL],[art.TRACK,art.SKY]]);cm=art.dual_grid(c)
for m in (art.WALL,art.SKY):assert np.array_equal(cm==m,np.repeat(np.repeat(c==m,16,0),16,1))
# A patch seam must follow the minimum error valley, not a fixed straight cut.
cost=np.full((16,9),100.,float);v=np.array([2,3,4,4,5,5,4,3,2,2,3,4,5,6,6,5]);cost[np.arange(16),v]=0
assert np.array_equal(art.seam(cost).sum(axis=1),v)
for k in range(4):
    variants,pal=art.variants(k);rgb=pal[variants].astype(float)
    for v in variants[1:]:
        # The shared outer pixels allow any adjacent combination of 4 variants.
        for axis in [0,1]:
            assert np.array_equal(np.take(v,0,axis),np.take(variants[0],0,axis))
            assert np.array_equal(np.take(v,-1,axis),np.take(variants[0],-1,axis))
        assert np.count_nonzero(v!=variants[0])>900, "identical interiors"
    assert len(np.unique(variants))>=32, "tone range crushed"
    for ai,axis in [(2,1),(1,0)]:
        step=np.abs(np.diff(rgb,axis=ai)).mean()
        edge=np.abs(np.take(rgb,0,ai)-np.take(rgb,-1,ai)).mean()
        # No systematic cross-block contrast jump, including masonry.
        assert edge<1.50*step,(k,ai,edge,step)
        print(art.MATS[k],"axis",axis,"seam/adjacent",round(edge/step,2))
im,data=art.build();f=np.asarray(im);g,t=art.read_map();mask=f[:16*g.shape[0]];z=art.zones(g,t)
base=mask%32
base[base==16]=art.TRACK
for code in [12,13,14,15]:base[base==code]=art.WATER
assert np.array_equal(base[8::16,8::16],z)
assert set(np.unique(mask))<=set(range(96))
assert f[:16*g.shape[0]].max()<96 and data['width']==48 and data['height']==72
print('PASS 4 original swatches / 16 compatible variants; 16 corner masks, centre agreement, walls, edge continuity, material variation, optimal seam.')
